import * as vscode from 'vscode';
import {
  EditError,
  addConnector,
  addField,
  addReference,
  addStep,
  connectInOrder,
  countOrphanedLinks,
  parseSkill,
  readForm,
  removeConnector,
  removeStep,
  renameStep,
  setAsks,
  setField,
  setFrontmatter,
  setSection,
  setStepContent,
  setTitle,
  unusedStepTitle,
  updateConnector,
  type ReservedName,
  type TextEdit,
} from '../core';
import { bodyAttributes, displayLanguage, html, translate } from './l10n';
import { openReference } from './open';
import { relativePath } from './path';

export const FORM_VIEW_ID = 'skillWorkflowEditor.form';
const REFRESH_DELAY_MS = 30;

export type Selection = { kind: 'basic' } | { kind: 'section'; name: ReservedName } | { kind: 'step'; id: string };

type FormEdit =
  | { field: 'name' | 'description' | 'title'; value: string }
  | { field: 'newField' | 'field'; key: string; value: string }
  | { field: 'section'; name: ReservedName; value: string }
  | { field: 'stepTitle' | 'stepContent' | 'asks'; id: string; value: string }
  | { field: 'newConnector'; id: string; to: string }
  | { field: 'connector'; id: string; index: number; label: string; to: string };

type FormMessage =
  | { type: 'ready' | 'save' | 'openPreview' | 'createSkill' | 'addStep' }
  | { type: 'select'; selection: Selection; detail?: number }
  | { type: 'edit'; seq: number; edit: FormEdit }
  | { type: 'removeConnector'; id: string; index: number }
  | { type: 'removeStep'; id: string }
  | { type: 'addReference'; step?: string }
  | { type: 'openFile'; path: string };

/** 左のサイドバーに、Skillの構成と入力フォームを表示する。 */
export class SkillFormView implements vscode.WebviewViewProvider, vscode.Disposable {
  private view: vscode.WebviewView | undefined;
  private uri: vscode.Uri | undefined;
  private selection: Selection = { kind: 'basic' };
  /** 選択中のステップの位置。Markdown側で名前が変わったときに追いかけるために使う。 */
  private stepIndex = -1;
  /** 選び直すたびに増える番号。名前の変更では増えず、入力中の欄を保つために使う。 */
  private selectionKey = 0;
  /** 次の表示で移る場所。名前の欄か、内容の中のH3の番号。 */
  private focus: 'title' | number | undefined;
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
    view.webview.html = page(view.webview, this.media);
  }

  get target(): vscode.Uri | undefined {
    return this.uri;
  }

  get selectedStep(): string | undefined {
    return this.selection.kind === 'step' ? this.selection.id : undefined;
  }

  setTarget(uri: vscode.Uri): void {
    if (this.isTarget(uri)) return;
    this.changeTarget(uri);
    this.changeSelection({ kind: 'basic' });
    this.scheduleRefresh();
  }

  /** 図のカードが選ばれたとき。 */
  async selectStep(uri: vscode.Uri, id: string): Promise<void> {
    await this.show();
    this.enqueue(async () => {
      this.changeTarget(uri);
      await this.select({ kind: 'step', id });
    });
  }

  /** 図の「上から順につなぐ」が押されたとき。 */
  connectInOrder(uri: vscode.Uri): void {
    this.setTarget(uri);
    this.enqueue(() => this.apply(connectInOrder));
  }

  show(): Thenable<void> {
    return vscode.commands.executeCommand(`${FORM_VIEW_ID}.focus`);
  }

  private enqueue(task: () => Promise<void>): void {
    this.queue = this.queue.then(task).catch((error: unknown) => {
      const message = error instanceof EditError ? translate(error) : error instanceof Error ? error.message : String(error);
      void vscode.window.showErrorMessage(message);
      if (!(error instanceof EditError)) console.error(error);
    });
  }

  private async receive(message: FormMessage): Promise<void> {
    switch (message.type) {
      case 'ready':
        return this.refresh();
      case 'select':
        return this.select(message.selection, message.detail);
      case 'edit':
        return this.edit(message.seq, message.edit);
      case 'addStep':
        return this.insertStep();
      case 'removeStep':
        return this.confirmRemoveStep(message.id);
      case 'removeConnector':
        return this.apply((source) => removeConnector(source, { from: message.id, index: message.index }));
      case 'addReference':
        return this.pickReference(message.step);
      case 'save':
        await (await this.document()).save();
        return this.refresh();
      case 'openFile':
        return openReference((await this.document()).uri, message.path);
      case 'openPreview':
        await vscode.commands.executeCommand('skillWorkflowEditor.showPreview', this.uri);
        return;
      case 'createSkill':
        // 名前や場所を尋ねる間、ほかの操作を待たせない。
        void vscode.commands.executeCommand('skillWorkflowEditor.createSkill');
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
      error = translate(reason);
    }
    // 結果より先に最新の値を届け、入力欄が古い値に戻らないようにする。
    await this.refresh();
    this.post({ type: 'result', seq, error });
  }

  /** 選択中のステップの次か、選んでいなければ末尾に加える。 */
  private async insertStep(): Promise<void> {
    const after = this.selectedStep ?? parseSkill((await this.document()).getText()).steps.at(-1)?.id;
    await this.apply((source) => addStep(source, { after, title: unusedStepTitle(source) }));
    const { steps } = parseSkill((await this.document()).getText());
    const added = steps[steps.findIndex((step) => step.id === after) + 1];
    if (added) await this.select({ kind: 'step', id: added.id }, 'title');
  }

  private async confirmRemoveStep(id: string): Promise<void> {
    const source = (await this.document()).getText();
    const steps = parseSkill(source).steps;
    const index = steps.findIndex((step) => step.id === id);
    if (index < 0) return;
    const orphaned = countOrphanedLinks(source, id);
    const remove = vscode.l10n.t('Delete');
    const answer = await vscode.window.showWarningMessage(
      vscode.l10n.t('Delete the step "{0}"?', steps[index]!.title),
      {
        modal: true,
        detail: orphaned
          ? vscode.l10n.t('Conditions that lead to this step: {0}. After deleting it, choose where they go next.', orphaned)
          : undefined,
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
    if (uri.scheme === 'untitled') throw new EditError('Save the file before adding references.');
    const folder = vscode.Uri.joinPath(uri, '..');
    const [file] =
      (await vscode.window.showOpenDialog({ title: vscode.l10n.t('Select a reference file'), openLabel: vscode.l10n.t('Add'), defaultUri: folder })) ?? [];
    if (!file) return;
    const path = relativePath(folder, file);
    if (!path) throw new EditError('Choose a file in the same folder as SKILL.md or below it, so that it can be distributed with the skill.');
    if (file.toString() === uri.toString()) throw new EditError('This file cannot refer to itself.');
    await this.apply((source) => addReference(source, { step, path }));
    if (step === undefined) await this.select({ kind: 'section', name: 'references' });
    else await this.refresh();
  }

  private async select(selection: Selection, focus?: 'title' | number): Promise<void> {
    this.changeSelection(selection);
    this.focus = focus;
    await this.refresh();
    await this.revealInEditor(typeof focus === 'number' ? focus : undefined);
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
    if (!(await vscode.workspace.applyEdit(edit))) throw new EditError('Could not edit the file.');
  }

  /** Markdownを表示しているエディタがあれば、選んだ項目の位置までスクロールする。 */
  private async revealInEditor(detail?: number): Promise<void> {
    const editor = vscode.window.visibleTextEditors.find(({ document }) => this.isTarget(document.uri));
    if (!editor) return;

    const { document } = editor;
    const doc = parseSkill(document.getText());
    const { selection } = this;
    const step = selection.kind === 'step' ? readForm(document.getText()).steps.find(({ id }) => id === selection.id) : undefined;
    const range =
      selection.kind === 'step'
        ? doc.steps.find((step) => step.id === selection.id)?.range
        : selection.kind === 'section'
          ? doc.reserved.find((section) => section.name === selection.name)?.range
          : undefined;
    const position = new vscode.Position((detail !== undefined && step?.details[detail]?.line) || (range?.start.line ?? 0), 0);
    editor.revealRange(new vscode.Range(position, position), vscode.TextEditorRevealType.InCenterIfOutsideViewport);
  }

  private async document(): Promise<vscode.TextDocument> {
    if (!this.uri) throw new EditError('Open a SKILL.md file.');
    return vscode.workspace.openTextDocument(this.uri);
  }

  private isTarget(uri: vscode.Uri): boolean {
    return uri.toString() === this.uri?.toString();
  }

  /** 「Convert with AI」のボタンは、対象があるときだけ表示する。 */
  private changeTarget(uri: vscode.Uri | undefined): void {
    this.uri = uri;
    void vscode.commands.executeCommand('setContext', 'skillWorkflowEditor.hasSkill', Boolean(uri));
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
      this.changeTarget(undefined);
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
        focus: this.focus,
        form,
      },
    });
    if (this.view) this.focus = undefined;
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
    case 'newField':
      return addField(source, edit.key, edit.value);
    case 'field':
      return setField(source, edit.key, edit.value);
    case 'title':
      return setTitle(source, edit.value);
    case 'section':
      return setSection(source, edit.name, edit.value);
    case 'stepTitle':
      return renameStep(source, edit.id, edit.value);
    case 'stepContent':
      return setStepContent(source, edit.id, edit.value);
    case 'asks':
      return setAsks(source, edit.id, edit.value);
    case 'newConnector':
      return addConnector(source, { from: edit.id, to: edit.to });
    case 'connector':
      return updateConnector(source, { from: edit.id, index: edit.index, to: edit.to, label: edit.label });
  }
}

function page(webview: vscode.Webview, media: vscode.Uri): string {
  const file = (name: string) => webview.asWebviewUri(vscode.Uri.joinPath(media, name)).toString();
  const csp = `default-src 'none'; style-src ${webview.cspSource}; script-src ${webview.cspSource};`;
  return `<!DOCTYPE html>
<html lang="${displayLanguage()}">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="${csp}">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <link rel="stylesheet" href="${file('form.css')}">
  <title>${html('Skill Editor')}</title>
</head>
<body ${bodyAttributes()}>
  <div id="empty" hidden>
    <p>${html('Open a SKILL.md file to edit its structure here.')}</p>
    <button class="primary" data-action="createSkill">${html('Create a new skill')}</button>
  </div>
  <div id="editor" hidden>
    <header>
      <span id="file"></span>
      <button data-action="openPreview">${html('Show diagram')}</button>
      <button data-action="save" id="save">${html('Save')}</button>
    </header>
    <nav id="outline" aria-label="${html('Skill structure')}"></nav>
    <section id="form" aria-label="${html('Input form')}"></section>
  </div>
  <script src="${file('form.js')}"></script>
</body>
</html>`;
}
