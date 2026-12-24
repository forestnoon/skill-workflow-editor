import * as vscode from 'vscode';
import { checkSkill, parseSkill, renderSvg, type Problem, type SkillDocument, type Theme } from '../core';
import { guideUri, readGuides } from './guides';
import { bodyAttributes, displayLanguage, html, translate } from './l10n';
import { editorColumn, openReference } from './open';

const UPDATE_DELAY_MS = 150;
const PNG_TIMEOUT_MS = 15_000;

type WebviewMessage =
  | { type: 'ready' }
  | { type: 'reveal'; line: number }
  | { type: 'selectStep'; id: string }
  | { type: 'connectInOrder' }
  | { type: 'convert' }
  | { type: 'export' }
  | { type: 'open'; ids: string[]; open: boolean }
  | { type: 'openFile'; path: string; line?: number }
  | { type: 'png'; id: number; data?: ArrayBuffer; error?: string };

interface PngRequest {
  svg: string;
  sent: boolean;
  resolve(data: Uint8Array): void;
  reject(error: Error): void;
}

export interface PreviewHandlers {
  onActive(): void;
  onSelectStep(id: string): void;
  onConnectInOrder(): void;
  onConvert(): void;
  onExport(): void;
}

/** 1つのMarkdownファイルに対応するプレビュー。 */
export class SkillPreview {
  private readonly panel: vscode.WebviewPanel;
  private readonly uri: vscode.Uri;
  private readonly subscriptions: vscode.Disposable[] = [];
  private timer: NodeJS.Timeout | undefined;
  private ready = false;
  private highlighted: string | undefined;
  /** 開いているカードと枠のID。 */
  private readonly opened = new Set<string>();
  /** 図に表示している資料。ここにあるファイルが変わったら、図を描き直す。 */
  private guideUris = new Set<string>();
  /** 資料を読んでいる間に次の更新が始まったら、古いほうの結果を捨てる。 */
  private version = 0;
  private nextRequestId = 0;
  private readonly pngRequests = new Map<number, PngRequest>();

  constructor(
    private currentDocument: vscode.TextDocument,
    media: vscode.Uri,
    private readonly diagnostics: vscode.DiagnosticCollection,
    private readonly handlers: PreviewHandlers,
  ) {
    const document = currentDocument;
    this.uri = document.uri;
    const folder = vscode.workspace.asRelativePath(document.uri, false).split('/').at(-2);
    this.panel = vscode.window.createWebviewPanel(
      'skillWorkflowEditor.preview',
      vscode.l10n.t('Workflow: {0}', folder ?? document.fileName.split(/[\\/]/).at(-1)!),
      { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true },
      { enableScripts: true, localResourceRoots: [media] },
    );

    this.subscriptions.push(
      this.panel.webview.onDidReceiveMessage((message: WebviewMessage) => {
        if (message.type === 'ready') {
          this.ready = true;
          void this.update();
          this.sendPngRequests();
        } else if (message.type === 'reveal') {
          void this.revealLine(message.line);
        } else if (message.type === 'selectStep') {
          this.handlers.onSelectStep(message.id);
        } else if (message.type === 'connectInOrder') {
          this.handlers.onConnectInOrder();
        } else if (message.type === 'convert') {
          this.handlers.onConvert();
        } else if (message.type === 'export') {
          this.handlers.onExport();
        } else if (message.type === 'open') {
          for (const id of message.ids) message.open ? this.opened.add(id) : this.opened.delete(id);
          void this.update();
        } else if (message.type === 'openFile') {
          void openReference(this.uri, message.path, message.line);
        } else {
          this.receivePng(message.id, message.data, message.error);
        }
      }),
      // 隠れたWebviewは破棄され、次に表示されたとき改めて「ready」が届く。
      this.panel.onDidChangeViewState(() => {
        if (!this.panel.visible) this.ready = false;
        if (this.panel.active) this.handlers.onActive();
      }),
      vscode.workspace.onDidChangeTextDocument((event) => {
        if (event.document.uri.toString() === this.uri.toString()) {
          this.currentDocument = event.document;
          this.scheduleUpdate();
        } else {
          this.guideChanged(event.document.uri);
        }
      }),
      vscode.window.onDidChangeActiveColorTheme(() => void this.update()),
    );
    if (this.uri.scheme !== 'untitled') {
      const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.joinPath(this.uri, '..'), '**/*.{md,markdown}'));
      const changed = (uri: vscode.Uri) => this.guideChanged(uri);
      this.subscriptions.push(watcher, watcher.onDidCreate(changed), watcher.onDidChange(changed), watcher.onDidDelete(changed));
    }
    this.panel.onDidDispose(() => {
      clearTimeout(this.timer);
      this.version = Number.NaN;
      this.pngRequests.forEach((request) => request.reject(new Error(vscode.l10n.t('The preview was closed.'))));
      this.diagnostics.delete(this.uri);
      this.subscriptions.forEach((subscription) => subscription.dispose());
    });

    // 読み込みが終わるとWebviewから「ready」が届き、そこで最初の図を送る。
    this.panel.webview.html = page(this.panel.webview, media);
  }

  get onDidDispose(): vscode.Event<void> {
    return this.panel.onDidDispose;
  }

  get document(): vscode.TextDocument {
    return this.currentDocument;
  }

  get active(): boolean {
    return this.panel.active;
  }

  /** フォームで選択中のステップを、図の上でも目立たせる。 */
  highlight(step: string | undefined): void {
    if (this.highlighted === step) return;
    this.highlighted = step;
    void this.panel.webview.postMessage({ type: 'highlight', step });
  }

  /** SVGをPNGに変換する。描画はWebviewに任せるため、プレビューを表示してから行う。 */
  async toPng(svg: string): Promise<Uint8Array> {
    const id = this.nextRequestId++;
    let timeout: NodeJS.Timeout | undefined;
    try {
      return await new Promise<Uint8Array>((resolve, reject) => {
        timeout = setTimeout(() => reject(new Error(vscode.l10n.t('Converting the diagram to an image took too long.'))), PNG_TIMEOUT_MS);
        this.pngRequests.set(id, { svg, sent: false, resolve, reject });
        this.reveal();
        this.sendPngRequests();
      });
    } finally {
      clearTimeout(timeout);
      this.pngRequests.delete(id);
    }
  }

  reveal(): void {
    this.panel.reveal(undefined, true);
  }

  /** 1なら1段階拡大、-1なら縮小し、0なら元の大きさに戻す。 */
  zoom(direction: 1 | -1 | 0): void {
    void this.panel.webview.postMessage({ type: 'zoom', direction });
  }

  dispose(): void {
    this.panel.dispose();
  }

  private sendPngRequests(): void {
    if (!this.ready) return;
    for (const [id, request] of this.pngRequests) {
      if (request.sent) continue;
      request.sent = true;
      void this.panel.webview.postMessage({ type: 'png', id, svg: request.svg });
    }
  }

  private receivePng(id: number, data: ArrayBuffer | undefined, error: string | undefined): void {
    const request = this.pngRequests.get(id);
    if (data) request?.resolve(new Uint8Array(data));
    else request?.reject(new Error(error ?? vscode.l10n.t('Could not convert the diagram to an image.')));
  }

  private guideChanged(uri: vscode.Uri): void {
    if (this.guideUris.has(uri.toString())) this.scheduleUpdate();
  }

  private scheduleUpdate(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.update(), UPDATE_DELAY_MS);
  }

  private async update(): Promise<void> {
    const version = ++this.version;
    const doc = parseSkill(this.currentDocument.getText());
    const problems = checkSkill(doc).map((problem) => ({ ...problem, message: translate(problem) }));
    this.diagnostics.set(this.uri, problems.map(toDiagnostic));
    const guides = await readGuides(this.uri, doc);
    if (version !== this.version) return;
    this.guideUris = new Set([...guides.keys()].map((path) => guideUri(this.uri, path).toString()));
    void this.panel.webview.postMessage({
      type: 'update',
      step: this.highlighted,
      svg: renderSvg(doc, { theme: currentTheme(), interactive: true, open: this.opened, guides }),
      problems: problems.map(({ code, severity, message, range }) => ({ severity, message, line: range.start.line, fixes: fixesFor(code, doc) })),
    });
  }

  private async revealLine(line: number): Promise<void> {
    const position = new vscode.Position(line, 0);
    const editor = await vscode.window.showTextDocument(this.uri, {
      viewColumn: editorColumn(this.uri),
      selection: new vscode.Range(position, position),
    });
    editor.revealRange(new vscode.Range(position, position), vscode.TextEditorRevealType.InCenterIfOutsideViewport);
  }
}

/** 問題の横に置く、直すためのボタン。書き始めたばかりで、書き直す文章がないときは置かない。 */
function fixesFor(code: string, { looseText }: SkillDocument): ('connectInOrder' | 'convert')[] {
  if (code === 'no-connectors') return ['connectInOrder', 'convert'];
  return code === 'no-steps' && looseText ? ['convert'] : [];
}

function currentTheme(): Theme {
  const { kind } = vscode.window.activeColorTheme;
  return kind === vscode.ColorThemeKind.Dark || kind === vscode.ColorThemeKind.HighContrast ? 'dark' : 'light';
}

const SEVERITIES = {
  error: vscode.DiagnosticSeverity.Error,
  warning: vscode.DiagnosticSeverity.Warning,
  info: vscode.DiagnosticSeverity.Information,
};

function toDiagnostic(problem: Problem): vscode.Diagnostic {
  const { start, end } = problem.range;
  const diagnostic = new vscode.Diagnostic(
    new vscode.Range(start.line, start.character, end.line, end.character),
    problem.message,
    SEVERITIES[problem.severity],
  );
  diagnostic.source = 'Skill';
  diagnostic.code = problem.code;
  return diagnostic;
}

function page(webview: vscode.Webview, media: vscode.Uri): string {
  const file = (name: string) => webview.asWebviewUri(vscode.Uri.joinPath(media, name)).toString();
  const modifier = process.platform === 'darwin' ? 'Cmd' : 'Ctrl';
  const csp = `default-src 'none'; style-src ${webview.cspSource}; img-src blob:; script-src ${webview.cspSource};`;
  return `<!DOCTYPE html>
<html lang="${displayLanguage()}">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="${csp}">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <link rel="stylesheet" href="${file('preview.css')}">
  <title>${html('Workflow diagram')}</title>
</head>
<body ${bodyAttributes()}>
  <header>
    <section id="problems" aria-live="polite"></section>
    <div id="zoom" role="group" aria-label="${html('Diagram size')}">
      <button data-zoom="-1" title="${html('Zoom out ({0})', `${modifier}+-`)}" aria-label="${html('Zoom out')}">−</button>
      <button data-zoom="0" id="zoom-level" title="${html('Reset zoom ({0})', `${modifier}+0`)}"></button>
      <button data-zoom="1" title="${html('Zoom in ({0})', `${modifier}++`)}" aria-label="${html('Zoom in')}">+</button>
    </div>
    <button id="open-all" class="secondary" hidden></button>
    <button id="export" class="secondary">${html('Export')}</button>
  </header>
  <main id="diagram"></main>
  <script src="${file('preview.js')}"></script>
</body>
</html>`;
}
