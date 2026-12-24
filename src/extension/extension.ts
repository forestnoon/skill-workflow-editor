import * as vscode from 'vscode';
import { exportDiagram, type ExportFormat } from './export';
import { SkillPreview } from './preview';

// VS CodeはSKILL.mdを、Markdownとは別の「skill」という言語として扱う。
const LANGUAGES = ['markdown', 'skill'];

export function activate(context: vscode.ExtensionContext): void {
  const diagnostics = vscode.languages.createDiagnosticCollection('markdown-skill-framework');
  const previews = new Map<string, SkillPreview>();

  const openPreview = (document: vscode.TextDocument): SkillPreview => {
    const key = document.uri.toString();
    const existing = previews.get(key);
    if (existing) {
      existing.reveal();
      return existing;
    }
    const preview = new SkillPreview(document, context.extensionUri, diagnostics);
    previews.set(key, preview);
    preview.onDidDispose(() => previews.delete(key));
    return preview;
  };

  /** 操作中のプレビューまたはエディタが表示しているMarkdownを返す。 */
  const currentDocument = (): vscode.TextDocument | undefined => {
    const active = [...previews.values()].find((preview) => preview.active);
    const document = active?.document ?? vscode.window.activeTextEditor?.document;
    if (document && LANGUAGES.includes(document.languageId)) return document;
    void vscode.window.showInformationMessage('Markdownファイルを開いてから実行してください。');
    return undefined;
  };

  const exportAs = (format: ExportFormat) => async () => {
    const document = currentDocument();
    if (document) await exportDiagram(document, format, () => openPreview(document));
  };

  context.subscriptions.push(
    diagnostics,
    vscode.commands.registerCommand('markdownSkillFramework.showPreview', () => {
      const document = currentDocument();
      if (document) openPreview(document);
    }),
    vscode.commands.registerCommand('markdownSkillFramework.exportSvg', exportAs('svg')),
    vscode.commands.registerCommand('markdownSkillFramework.exportPng', exportAs('png')),
    { dispose: () => previews.forEach((preview) => preview.dispose()) },
  );
}
