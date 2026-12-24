import * as vscode from 'vscode';
import {
  EditError,
  START_ID,
  addBranch,
  addReference,
  addStep,
  countOrphanedLinks,
  parseSkill,
  readForm,
  removeConnector,
  removeStep,
  renameStep,
  setFrontmatter,
  setSection,
  setStepContent,
  setTitle,
  unusedStepTitle,
  updateConnector,
  type ReservedName,
  type TextEdit,
} from '../core';
import { relativePath } from './path';

export const FORM_VIEW_ID = 'markdownSkillFramework.form';
const REFRESH_DELAY_MS = 30;
const NEW_CONDITION = '新しい条件';

export type Selection = { kind: 'basic' } | { kind: 'section'; name: ReservedName } | { kind: 'step'; id: string };

type FormEdit =
  | { field: 'name' | 'description' | 'title'; value: string }
  | { field: 'section'; name: ReservedName; value: string }
  | { field: 'stepTitle' | 'stepContent'; id: string; value: string }
  | { field: 'newConnector'; id: string; label: string; to: string }
  | { field: 'connector'; id: string; index: number; label: string; to: string };

type FormMessage =
  | { type: 'ready' | 'save' | 'openPreview' | 'openMarkdown' | 'createSkill' | 'addStep' }
  | { type: 'select'; selection: Selection }
  | { type: 'edit'; seq: number; edit: FormEdit }
  | { type: 'removeConnector'; id: string; index: number }
  | { type: 'removeStep'; id: string }
  | { type: 'addReference'; step?: string };

/** 左のサイドバーに、Skillの構成と入力フォームを表示する。 */
export class SkillFormView implements vscode.WebviewViewProvider, vscode.Disposable {
  private view: vscode.WebviewView | undefined;
  private uri: vscode.Uri | undefined;
  private selection: Selection = { kind: 'basic' };
  /** 選択中のステップの位置。Markdown側で名前が変わったときに追いかけるために使う。 */
  private stepIndex = -1;
  /** 選び直すたびに増える番号。名前の変更では増えず、入力中の欄を保つために使う。 */
  private selectionKey = 0;
  private focusTitle = false;
  private timer: NodeJS.Timeout | undefined;
  /** 編集を届いた順に1つずつ処理する。 */
  private queue: Promise<void> = Promise.resolve();
  private readonly selectEmitter = new vscode.EventEmitter<void>();
  private readonly subscriptions: vscode.Disposable[];

  /** 選択中のステップか、対象のファイルが変わった。 */
  readonly onDidSelect = this.selectEmitter.event;

  constructor(private readonly media: vscode.Uri) {
    const refresh = (document: vscode.TextDocument) => {
      if (this.isTarget(document.uri)) this.scheduleRefresh();
    };
    this.subscriptions = [
      this.selectEmitter,
      vscode.workspace.onDidChangeTextDocument((event) => refresh(event.document)),
      vscode.workspace.onDidSaveTextDocument(refresh),
      vscode.workspace.onDidDeleteFiles(() => this.scheduleRefresh()),
    ];
  }

  dispose(): void {
    clearTimeout(this.timer);
    this.subscriptions.forEach((subscription) => subscription.dispose());
  }

  resolveWebviewView(view: vscode.WebviewView): void {
    this.view = view;
    view.webview.options = { enableScripts: true, localResourceRoots: [this.media] };
    view.webview.onDidReceiveMessage((message: FormMessage) => this.enqueue(() => this.receive(message)));
    view.onDidDispose(() => {
      this.view = undefined;
    });
    view.webview.html = html(view.webview, this.media);
  }

  get target(): vscode.Uri | undefined {
    return this.uri;
  }

  get selectedStep(): string | undefined {
    return this.selection.kind === 'step' ? this.selection.id : undefined;
  }

  setTarget(uri: vscode.Uri): void {
    if (this.isTarget(uri)) return;
    this.uri = uri;
    this.changeSelection({ kind: 'basic' });
    this.scheduleRefresh();
  }

  /** 図のカードが選ばれたとき。 */
  async selectStep(uri: vscode.Uri, id: string): Promise<void> {
    await this.show();
    this.enqueue(async () => {
      this.uri = uri;
      await this.select({ kind: 'step', id });
    });
  }

  /** 図の「+」が押されたとき。 */
  async addStepAfter(uri: vscode.Uri, after: string): Promise<void> {
    await this.show();
    this.enqueue(async () => {
      this.uri = uri;
      await this.insertStep(after === START_ID ? undefined : after);
    });
  }

  show(): Thenable<void> {
    return vscode.commands.executeCommand(`${FORM_VIEW_ID}.focus`);
  }

  private enqueue(task: () => Promise<void>): void {
    this.queue = this.queue.then(task).catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      void vscode.window.showErrorMessage(message);
      if (!(error instanceof EditError)) console.error(error);
    });
  }

  private async receive(message: FormMessage): Promise<void> {
    switch (message.type) {
      case 'ready':
        return this.refresh();
      case 'select':
        return this.select(message.selection);
      case 'edit':
        return this.edit(message.seq, message.edit);
      case 'addStep':
        return this.insertStepFromOutline();
      case 'removeStep':
        return this.confirmRemoveStep(message.id);
      case 'removeConnector':
        return this.apply((source) => removeConnector(source, { from: message.id, index: message.index }));
      case 'addReference':
        return this.pickReference(message.step);
      case 'save':
        await (await this.document()).save();
        return this.refresh();
      case 'openMarkdown':
        await this.revealInEditor(true);
        return;
      case 'openPreview':
        await vscode.commands.executeCommand('markdownSkillFramework.showPreview', this.uri);
        return;
      case 'createSkill':
        // 名前や場所を尋ねる間、ほかの操作を待たせない。
        void vscode.commands.executeCommand('markdownSkillFramework.createSkill');
    }
  }

  private async edit(seq: number, edit: FormEdit): Promise<void> {
    let error: string | undefined;
    try {
      await this.apply((source) => toTextEdit(source, edit));
      if (edit.field === 'stepTitle' && this.selectedStep === edit.id) {
        const { steps } = readForm((await this.document()).getText());
        const renamed = steps[this.stepIndex];
        if (renamed) this.changeSelection({ kind: 'step', id: renamed.id }, false);
      }
    } catch (reason) {
      if (!(reason instanceof EditError)) throw reason;
      error = reason.message;
    }
    // 結果より先に最新の値を届け、入力欄が古い値に戻らないようにする。
    await this.refresh();
    this.post({ type: 'result', seq, error });
  }

  private async insertStepFromOutline(): Promise<void> {
    const { steps } = parseSkill((await this.document()).getText());
    const last = steps.at(-1)?.id;
    await this.insertStep(this.selectedStep ?? last, this.selectedStep !== undefined);
  }

  private async insertStep(after: string | undefined, connect = true): Promise<void> {
    await this.apply((source) => {
      // 分岐のあるステップからは自動でつながらないため、条件を仮に置いてつないでおく。
      const auto = parseSkill(source).edges.some((edge) => edge.from === after && edge.auto);
      return addStep(source, {
        after,
        title: unusedStepTitle(source),
        condition: connect && !auto ? NEW_CONDITION : undefined,
      });
    });
    const { steps } = parseSkill((await this.document()).getText());
    const added = steps[steps.findIndex((step) => step.id === after) + 1];
    if (added) await this.select({ kind: 'step', id: added.id }, true);
  }

  private async confirmRemoveStep(id: string): Promise<void> {
    const source = (await this.document()).getText();
    const steps = parseSkill(source).steps;
    const index = steps.findIndex((step) => step.id === id);
    if (index < 0) return;
    const orphaned = countOrphanedLinks(source, id);
    const remove = '削除';
    const answer = await vscode.window.showWarningMessage(
      `ステップ「${steps[index]!.title}」を削除しますか？`,
      {
        modal: true,
        detail: orphaned ? `このステップへ進む分岐が${orphaned}件あります。削除した後に、行き先を選び直してください。` : undefined,
      },
      remove,
    );
    if (answer !== remove) return;
    await this.apply((text) => removeStep(text, id));
    const next = steps[index + 1] ?? steps[index - 1];
    await this.select(next ? { kind: 'step', id: next.id } : { kind: 'basic' });
  }

  private async pickReference(step: string | undefined): Promise<void> {
    const { uri } = await this.document();
    if (uri.scheme === 'untitled') throw new EditError('参照資料を追加する前に、ファイルを保存してください。');
    const folder = vscode.Uri.joinPath(uri, '..');
    const [file] =
      (await vscode.window.showOpenDialog({ title: '参照資料を選択', openLabel: '追加', defaultUri: folder })) ?? [];
    if (!file) return;
    const path = relativePath(folder, file);
    if (!path) throw new EditError('Skillと一緒に配布できるよう、SKILL.mdと同じフォルダー以下のファイルを選んでください。');
    if (file.toString() === uri.toString()) throw new EditError('このファイル自身は参照資料にできません。');
    const label = path.split('/').at(-1)!.replace(/(.)\.[^.]+$/, '$1');
    await this.apply((source) => addReference(source, { step, path, label }));
    if (step === undefined) await this.select({ kind: 'section', name: 'references' });
    else await this.refresh();
  }

  private async select(selection: Selection, focusTitle = false): Promise<void> {
    this.changeSelection(selection);
    this.focusTitle = focusTitle;
    await this.refresh();
    await this.revealInEditor(false);
  }

  private changeSelection(selection: Selection, rebuild = true): void {
    this.selection = selection;
    if (rebuild) this.selectionKey++;
    this.selectEmitter.fire();
  }

  private async apply(build: (source: string) => TextEdit): Promise<void> {
    const document = await this.document();
    const { start, end, text } = build(document.getText());
    if (start === end && !text) return;
    const edit = new vscode.WorkspaceEdit();
    edit.replace(document.uri, new vscode.Range(document.positionAt(start), document.positionAt(end)), text);
    if (!(await vscode.workspace.applyEdit(edit))) throw new EditError('ファイルを編集できませんでした。');
  }

  /** Markdownを表示しているエディタがあれば、選んだ項目の位置までスクロールする。 */
  private async revealInEditor(open: boolean): Promise<void> {
    const document = await this.document();
    const visible = vscode.window.visibleTextEditors.find((editor) => this.isTarget(editor.document.uri));
    if (!visible && !open) return;

    const doc = parseSkill(document.getText());
    const { selection } = this;
    const range =
      selection.kind === 'step'
        ? doc.steps.find((step) => step.id === selection.id)?.range
        : selection.kind === 'section'
          ? doc.reserved.find((section) => section.name === selection.name)?.range
          : undefined;
    const position = new vscode.Position(range?.start.line ?? 0, 0);
    const target = new vscode.Range(position, position);
    const editor = open
      ? await vscode.window.showTextDocument(document, { viewColumn: visible?.viewColumn, selection: target })
      : visible!;
    editor.revealRange(target, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
  }

  private async document(): Promise<vscode.TextDocument> {
    if (!this.uri) throw new EditError('SKILL.mdを開いてください。');
    return vscode.workspace.openTextDocument(this.uri);
  }

  private isTarget(uri: vscode.Uri): boolean {
    return uri.toString() === this.uri?.toString();
  }

  private scheduleRefresh(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.enqueue(() => this.refresh()), REFRESH_DELAY_MS);
  }

  private async refresh(): Promise<void> {
    let document: vscode.TextDocument;
    try {
      document = await this.document();
    } catch {
      // 対象がまだないか、ファイルが削除された。
      this.uri = undefined;
      this.post({ type: 'state', state: undefined });
      return;
    }

    const form = readForm(document.getText());
    this.followStep(form.steps.map((step) => step.id));
    this.post({
      type: 'state',
      state: {
        file: vscode.workspace.asRelativePath(document.uri, false),
        dirty: document.isDirty,
        key: `${document.uri.toString()}#${this.selectionKey}`,
        selection: this.selection,
        focusTitle: this.focusTitle,
        form,
      },
    });
    if (this.view) this.focusTitle = false;
  }

  /** Markdown側で見出しが書き換えられても、同じ位置のステップを選び続ける。 */
  private followStep(ids: string[]): void {
    if (this.selection.kind !== 'step') return;
    const index = ids.indexOf(this.selection.id);
    if (index >= 0) {
      this.stepIndex = index;
      return;
    }
    const id = ids[this.stepIndex];
    if (id) this.changeSelection({ kind: 'step', id }, false);
    else this.changeSelection({ kind: 'basic' });
  }

  private post(message: unknown): void {
    void this.view?.webview.postMessage(message);
  }
}

function toTextEdit(source: string, edit: FormEdit): TextEdit {
  switch (edit.field) {
    case 'name':
    case 'description':
      return setFrontmatter(source, edit.field, edit.value);
    case 'title':
      return setTitle(source, edit.value);
    case 'section':
      return setSection(source, edit.name, edit.value);
    case 'stepTitle':
      return renameStep(source, edit.id, edit.value);
    case 'stepContent':
      return setStepContent(source, edit.id, edit.value);
    case 'newConnector':
      return addBranch(source, { from: edit.id, to: edit.to, label: edit.label });
    case 'connector':
      return updateConnector(source, { from: edit.id, index: edit.index, to: edit.to, label: edit.label });
  }
}

function html(webview: vscode.Webview, media: vscode.Uri): string {
  const file = (name: string) => webview.asWebviewUri(vscode.Uri.joinPath(media, name)).toString();
  const csp = `default-src 'none'; style-src ${webview.cspSource}; script-src ${webview.cspSource};`;
  return `<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="${csp}">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <link rel="stylesheet" href="${file('form.css')}">
  <title>Skillの構成</title>
</head>
<body>
  <div id="empty" hidden>
    <p>SKILL.mdを開くと、ここで構成を編集できます。</p>
    <button class="primary" data-action="createSkill">新しいSkillを作成</button>
  </div>
  <div id="editor" hidden>
    <header>
      <span id="file"></span>
      <button data-action="openPreview">図を表示</button>
      <button data-action="save" id="save">保存</button>
    </header>
    <nav id="outline" aria-label="Skillの構成"></nav>
    <section id="form" aria-label="入力フォーム"></section>
  </div>
  <script src="${file('form.js')}"></script>
</body>
</html>`;
}
