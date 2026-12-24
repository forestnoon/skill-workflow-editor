import type * as vscode from 'vscode';

/** folder以下にあるfileへの相対パス。folderの外にある場合はundefined。 */
export function relativePath(folder: vscode.Uri, file: vscode.Uri): string | undefined {
  if (folder.scheme !== file.scheme || folder.authority !== file.authority) return undefined;
  const base = `${folder.path.replace(/\/$/, '')}/`;
  // Windowsでは、ドライブ文字の大文字と小文字が揃わないことがある。
  const matches = /^\/[a-z]:/i.test(base)
    ? file.path.toLowerCase().startsWith(base.toLowerCase())
    : file.path.startsWith(base);
  return matches ? file.path.slice(base.length) : undefined;
}
