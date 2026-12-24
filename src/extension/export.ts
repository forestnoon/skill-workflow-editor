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
    title: 'ワークフロー図を書き出す',
    defaultUri: defaultUri(document, `${doc.frontmatter?.name ?? 'workflow'}.${format}`),
    filters: { [format.toUpperCase()]: [format] },
  });
  if (!target) return;

  try {
    // 資料やREADMEに載せることを想定し、エディタのテーマにかかわらず明るい配色で書き出す。
    const svg = renderSvg(doc, { theme: 'light' });
    const content = format === 'svg' ? new TextEncoder().encode(`${svg}\n`) : await openPreview().toPng(svg);
    await vscode.workspace.fs.writeFile(target, content);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    void vscode.window.showErrorMessage(`ワークフロー図を書き出せませんでした：${reason}`);
    return;
  }

  void notify(target, checkSkill(doc).filter((problem) => problem.severity === 'error').length);
}

async function notify(target: vscode.Uri, errorCount: number): Promise<void> {
  const message = `${target.path.split('/').at(-1)}を書き出しました。`;
  const open = '開く';
  const selected = errorCount
    ? await vscode.window.showWarningMessage(`${message}記法のエラーが${errorCount}件残っています。`, open)
    : await vscode.window.showInformationMessage(message, open);
  if (selected === open) await vscode.commands.executeCommand('vscode.open', target);
}

function defaultUri(document: vscode.TextDocument, fileName: string): vscode.Uri | undefined {
  const folder = document.isUntitled
    ? vscode.workspace.workspaceFolders?.[0]?.uri
    : vscode.Uri.joinPath(document.uri, '..');
  return folder && vscode.Uri.joinPath(folder, fileName.replace(/[\\/:*?"<>|\x00-\x1f]/g, '-'));
}
