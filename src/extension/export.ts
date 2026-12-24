import * as vscode from 'vscode';
import { checkSkill, parseSkill, renderSvg, type Guides, type SkillDocument } from '../core';
import { readGuides } from './guides';
import type { SkillPreview } from './preview';

interface ExportOptions {
  format: 'svg' | 'png';
  /** カードをすべて開き、省かずに書き出す。 */
  full: boolean;
}

export async function exportDiagram(document: vscode.TextDocument, openPreview: () => SkillPreview): Promise<void> {
  const doc = parseSkill(document.getText());
  const guides = await readGuides(document.uri, doc);
  const options = await chooseOptions(doc, guides);
  if (!options) return;
  const { format, full } = options;
  const target = await vscode.window.showSaveDialog({
    title: vscode.l10n.t('Export the workflow diagram'),
    defaultUri: defaultUri(document, `${doc.frontmatter?.name ?? 'workflow'}.${format}`),
    filters: { [format.toUpperCase()]: [format] },
  });
  if (!target) return;

  try {
    // 資料やREADMEに載せることを想定し、エディタのテーマにかかわらず、明るい配色で書き出す。
    const svg = renderSvg(doc, { theme: 'light', open: full ? 'all' : undefined, guides });
    const content = format === 'svg' ? new TextEncoder().encode(`${svg}\n`) : await openPreview().toPng(svg);
    await vscode.workspace.fs.writeFile(target, content);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    void vscode.window.showErrorMessage(vscode.l10n.t('Could not export the workflow diagram: {0}', reason));
    return;
  }

  void notify(target, checkSkill(doc).filter((problem) => problem.severity === 'error').length);
}

/** 中身と形式を、1回で選んでもらう。省くものがないSkillでは、形式だけを尋ねる。 */
async function chooseOptions(doc: SkillDocument, guides: Guides): Promise<ExportOptions | undefined> {
  const { t } = vscode.l10n;
  const png = t('Easy to paste into slides and documents');
  const svg = t('Stays sharp at any size');
  const expandable = renderSvg(doc, { open: 'all', guides }) !== renderSvg(doc, { guides });
  const items: (vscode.QuickPickItem & Partial<ExportOptions>)[] = expandable
    ? [
        { label: t('Every card opened'), kind: vscode.QuickPickItemKind.Separator },
        { label: t('Full text as PNG'), description: png, format: 'png', full: true },
        { label: t('Full text as SVG'), description: svg, format: 'svg', full: true },
        { label: t('Card details hidden'), kind: vscode.QuickPickItemKind.Separator },
        { label: t('Summary as PNG'), description: png, format: 'png', full: false },
        { label: t('Summary as SVG'), description: svg, format: 'svg', full: false },
      ]
    : [
        { label: 'PNG', description: png, format: 'png', full: true },
        { label: 'SVG', description: svg, format: 'svg', full: true },
      ];
  const picked = await vscode.window.showQuickPick(items, {
    title: t('Export the workflow diagram'),
    placeHolder: expandable ? t('Choose what to include and the file format') : t('Choose the file format'),
  });
  return picked?.format && { format: picked.format, full: Boolean(picked.full) };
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
