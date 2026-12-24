import * as vscode from 'vscode';
import { createSkill } from './create';
import { exportDiagram, type ExportFormat } from './export';
import { FORM_VIEW_ID, SkillFormView } from './form';
import { SkillPreview } from './preview';

// VS CodeはSKILL.mdを、Markdownとは別の「skill」という言語として扱う。
const LANGUAGES = ['markdown', 'skill'];

export function activate(context: vscode.ExtensionContext): void {
  const media = vscode.Uri.joinPath(context.extensionUri, 'media');
  const diagnostics = vscode.languages.createDiagnosticCollection('markdown-skill-framework');
  const previews = new Map<string, SkillPreview>();
  const form = new SkillFormView(media);

  const openPreview = (document: vscode.TextDocument): SkillPreview => {
    form.setTarget(document.uri);
    const key = document.uri.toString();
    const existing = previews.get(key);
    if (existing) {
      existing.reveal();
      return existing;
    }
    const preview = new SkillPreview(document, media, diagnostics, {
      onActive: () => form.setTarget(document.uri),
      onSelectStep: (id) => void form.selectStep(document.uri, id),
      onConnectInOrder: () => form.connectInOrder(document.uri),
    });
    previews.set(key, preview);
    preview.onDidDispose(() => previews.delete(key));
    highlight();
    return preview;
  };

  const highlight = () => {
    for (const [key, preview] of previews) {
      preview.highlight(form.target?.toString() === key ? form.selectedStep : undefined);
    }
  };

  /** フォームの対象にするのは、SKILL.mdか、プレビューを開いているMarkdownに限る。 */
  const follow = (editor: vscode.TextEditor | undefined) => {
    if (!editor) return;
    const { uri, languageId } = editor.document;
    if (languageId === 'skill' || uri.path.endsWith('/SKILL.md') || previews.has(uri.toString())) form.setTarget(uri);
  };

  /** 操作中のプレビュー、エディタ、フォームの順に、対象のMarkdownを探す。 */
  const currentDocument = async (): Promise<vscode.TextDocument | undefined> => {
    const active = [...previews.values()].find((preview) => preview.active);
    const document = active?.document ?? vscode.window.activeTextEditor?.document;
    if (document && LANGUAGES.includes(document.languageId)) return document;
    if (form.target) return vscode.workspace.openTextDocument(form.target);
    void vscode.window.showInformationMessage(vscode.l10n.t('Open a Markdown file first.'));
    return undefined;
  };

  const zoom = (direction: 1 | -1 | 0) => () => [...previews.values()].find((preview) => preview.active)?.zoom(direction);

  const exportAs = (format: ExportFormat) => async () => {
    const document = await currentDocument();
    if (document) await exportDiagram(document, format, () => openPreview(document));
  };

  context.subscriptions.push(
    diagnostics,
    form,
    form.onDidSelect(highlight),
    vscode.window.onDidChangeActiveTextEditor(follow),
    vscode.window.registerWebviewViewProvider(FORM_VIEW_ID, form, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
    vscode.commands.registerCommand('markdownSkillFramework.showPreview', async (uri?: unknown) => {
      const document = uri instanceof vscode.Uri ? await vscode.workspace.openTextDocument(uri) : await currentDocument();
      if (document) openPreview(document);
    }),
    vscode.commands.registerCommand('markdownSkillFramework.createSkill', async () => {
      const document = await createSkill();
      if (!document) return;
      await vscode.window.showTextDocument(document, { viewColumn: vscode.ViewColumn.One, preview: false });
      openPreview(document);
      await form.show();
    }),
    vscode.commands.registerCommand('markdownSkillFramework.exportSvg', exportAs('svg')),
    vscode.commands.registerCommand('markdownSkillFramework.exportPng', exportAs('png')),
    vscode.commands.registerCommand('markdownSkillFramework.zoomIn', zoom(1)),
    vscode.commands.registerCommand('markdownSkillFramework.zoomOut', zoom(-1)),
    vscode.commands.registerCommand('markdownSkillFramework.zoomReset', zoom(0)),
    { dispose: () => previews.forEach((preview) => preview.dispose()) },
  );
  [...vscode.window.visibleTextEditors, vscode.window.activeTextEditor].forEach(follow);
}
