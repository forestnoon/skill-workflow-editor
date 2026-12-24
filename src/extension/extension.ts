import * as vscode from 'vscode';
import { convertSkill } from './convert';
import { createSkill } from './create';
import { exportDiagram } from './export';
import { FORM_VIEW_ID, SkillFormView } from './form';
import { tabUri } from './open';
import { SkillPreview } from './preview';

// VS CodeはSKILL.mdを、Markdownとは別の「skill」という言語として扱う。
const LANGUAGES = ['markdown', 'skill'];
const CONVERT_VIEW_ID = 'skillWorkflowEditor.convert';

export function activate(context: vscode.ExtensionContext): void {
  const media = vscode.Uri.joinPath(context.extensionUri, 'media');
  const diagnostics = vscode.languages.createDiagnosticCollection('skill-workflow-editor');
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
      onConvert: () => void convertSkill(preview.document, context),
      onExport: () => void exportDocument(preview.document),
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
  const follow = (uri: vscode.Uri | undefined, languageId?: string) => {
    if (!uri) return;
    if (languageId === 'skill' || uri.path.endsWith('/SKILL.md') || previews.has(uri.toString())) form.setTarget(uri);
  };
  const followEditor = (editor: vscode.TextEditor | undefined) => follow(editor?.document.uri, editor?.document.languageId);

  /**
   * 「Markdown Preview」で開いたファイルは、文字のエディタとしては見つからないため、タブからも探す。
   * 対象がまだないときは、裏に隠れているタブも候補にする。
   */
  let activeUri: string | undefined;
  const followTabs = () => {
    const { all, activeTabGroup } = vscode.window.tabGroups;
    if (!form.target) {
      all.flatMap(({ tabs }) => tabs).forEach((tab) => follow(tabUri(tab)));
      all.forEach(({ activeTab }) => follow(tabUri(activeTab)));
    }
    // 保存の印が付いたときなどにも呼ばれるので、別のファイルに切り替わったときだけ追いかける。
    const uri = tabUri(activeTabGroup.activeTab);
    if (uri?.toString() === activeUri) return;
    activeUri = uri?.toString();
    follow(uri);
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

  /** フォームに表示しているMarkdown。サイドバーのボタンは、別のファイルを開いていてもこちらを対象にする。 */
  const formDocument = async () => (form.target ? vscode.workspace.openTextDocument(form.target) : currentDocument());

  const zoom = (direction: 1 | -1 | 0) => () => [...previews.values()].find((preview) => preview.active)?.zoom(direction);

  const exportDocument = (document: vscode.TextDocument) => exportDiagram(document, () => openPreview(document));

  context.subscriptions.push(
    diagnostics,
    form,
    form.onDidSelect(highlight),
    vscode.window.onDidChangeActiveTextEditor(followEditor),
    vscode.window.tabGroups.onDidChangeTabs(followTabs),
    vscode.window.tabGroups.onDidChangeTabGroups(followTabs),
    vscode.window.registerWebviewViewProvider(FORM_VIEW_ID, form, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
    // 項目のない枠にすると、package.jsonのviewsWelcomeに書いた説明とボタンが表示される。
    vscode.window.registerTreeDataProvider<never>(CONVERT_VIEW_ID, { getChildren: () => [], getTreeItem: (item) => item }),
    vscode.commands.registerCommand('skillWorkflowEditor.showPreview', async (uri?: unknown) => {
      const document = uri instanceof vscode.Uri ? await vscode.workspace.openTextDocument(uri) : await currentDocument();
      if (document) openPreview(document);
    }),
    vscode.commands.registerCommand('skillWorkflowEditor.createSkill', async () => {
      const document = await createSkill();
      if (!document) return;
      await vscode.window.showTextDocument(document, { viewColumn: vscode.ViewColumn.One, preview: false });
      openPreview(document);
      await form.show();
    }),
    vscode.commands.registerCommand('skillWorkflowEditor.convertSkill', async () => {
      const document = await currentDocument();
      if (document) await convertSkill(document, context);
    }),
    vscode.commands.registerCommand('skillWorkflowEditor.convertFromForm', async () => {
      const document = await formDocument();
      if (document) await convertSkill(document, context);
    }),
    vscode.commands.registerCommand('skillWorkflowEditor.export', async () => {
      const document = await currentDocument();
      if (document) await exportDocument(document);
    }),
    vscode.commands.registerCommand('skillWorkflowEditor.exportFromForm', async () => {
      const document = await formDocument();
      if (document) await exportDocument(document);
    }),
    vscode.commands.registerCommand('skillWorkflowEditor.zoomIn', zoom(1)),
    vscode.commands.registerCommand('skillWorkflowEditor.zoomOut', zoom(-1)),
    vscode.commands.registerCommand('skillWorkflowEditor.zoomReset', zoom(0)),
    { dispose: () => previews.forEach((preview) => preview.dispose()) },
  );
  [...vscode.window.visibleTextEditors, vscode.window.activeTextEditor].forEach(followEditor);
  followTabs();
}
