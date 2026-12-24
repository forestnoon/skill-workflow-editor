import * as vscode from 'vscode';
import { checkSkill, parseSkill, renderSvg } from '../core';
import type { SkillPreview } from './preview';

export type ExportFormat = 'svg' | 'png';

export async function exportDiagram(
  document: vscode.TextDocument,
  format: ExportFormat,
  openPreview: () => SkillPreview,
): Promise<void> {
  const doc = parseSkill(document.getText());
  const target = await vscode.window.showSaveDialog({
    title: vscode.l10n.t('Export the workflow diagram'),
    defaultUri: defaultUri(document, `${doc.frontmatter?.name ?? 'workflow'}.${format}`),
    filters: { [format.toUpperCase()]: [format] },
  });
  if (!target) return;

  try {
    // 資料やREADMEに載せることを想定し、エディタのテーマと表示言語にかかわらず、明るい配色とSkillの本文の言語で書き出す。
    const svg = renderSvg(doc, { theme: 'light' });
    const content = format === 'svg' ? new TextEncoder().encode(`${svg}\n`) : await openPreview().toPng(svg);
    await vscode.workspace.fs.writeFile(target, content);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    void vscode.window.showErrorMessage(vscode.l10n.t('Could not export the workflow diagram: {0}', reason));
    return;
  }

  void notify(target, checkSkill(doc).filter((problem) => problem.severity === 'error').length);
}

async function notify(target: vscode.Uri, errorCount: number): Promise<void> {
  const name = target.path.split('/').at(-1)!;
  const open = vscode.l10n.t('Open');
  const selected = errorCount
    ? await vscode.window.showWarningMessage(vscode.l10n.t('Exported {0}. Notation errors remaining: {1}', name, errorCount), open)
    : await vscode.window.showInformationMessage(vscode.l10n.t('Exported {0}.', name), open);
  if (selected === open) await vscode.commands.executeCommand('vscode.open', target);
}

function defaultUri(document: vscode.TextDocument, fileName: string): vscode.Uri | undefined {
  const folder = document.isUntitled
    ? vscode.workspace.workspaceFolders?.[0]?.uri
    : vscode.Uri.joinPath(document.uri, '..');
  return folder && vscode.Uri.joinPath(folder, fileName.replace(/[\\/:*?"<>|\x00-\x1f]/g, '-'));
}
