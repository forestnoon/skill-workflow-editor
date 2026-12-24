import * as vscode from 'vscode';

/** uriを表示しているエディタの列。表示していなければ、最初の列。 */
export function editorColumn(uri: vscode.Uri): vscode.ViewColumn {
  const visible = vscode.window.visibleTextEditors.find((editor) => editor.document.uri.toString() === uri.toString());
  return visible?.viewColumn ?? vscode.ViewColumn.One;
}

/** SKILL.mdに書かれた資料を、SKILL.mdと同じ列に開く。 */
export async function openReference(skill: vscode.Uri, path: string): Promise<void> {
  if (skill.scheme === 'untitled') {
    void vscode.window.showWarningMessage('資料を開く前に、SKILL.mdを保存してください。');
    return;
  }
  const target = vscode.Uri.joinPath(skill, '..', path);
  try {
    const { type } = await vscode.workspace.fs.stat(target);
    if (type & vscode.FileType.Directory) await vscode.commands.executeCommand('revealInExplorer', target);
    else await vscode.commands.executeCommand('vscode.open', target, { viewColumn: editorColumn(skill), preview: !isPreviewTab(skill) });
  } catch {
    void vscode.window.showWarningMessage(`「${path}」を開けませんでした。ファイルがあるか確認してください。`);
  }
}

/** 仮のタブ（名前が斜体のタブ）は、次に仮で開いたファイルに置き換わる。 */
function isPreviewTab(uri: vscode.Uri): boolean {
  return vscode.window.tabGroups.all
    .flatMap(({ tabs }) => tabs)
    .some(({ isPreview, input }) => isPreview && input instanceof vscode.TabInputText && input.uri.toString() === uri.toString());
}
