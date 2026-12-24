import * as vscode from 'vscode';

/** Agent Skillsの仕様で定められた、nameの形式。 */
const NAME_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** Skill名のフォルダーとSKILL.mdを作る。取り消された場合はundefinedを返す。 */
export async function createSkill(): Promise<vscode.TextDocument | undefined> {
  const name = await vscode.window.showInputBox({
    title: vscode.l10n.t('Create a new skill'),
    prompt: vscode.l10n.t('Skill name (also used as the folder name)'),
    placeHolder: vscode.l10n.t('Example: {0}', 'expense-approval'),
    validateInput: (value) =>
      NAME_PATTERN.test(value) && value.length <= 64
        ? undefined
        : vscode.l10n.t('Use lowercase letters, numbers, and hyphens, up to 64 characters.'),
  });
  if (!name) return undefined;

  const [parent] =
    (await vscode.window.showOpenDialog({
      title: vscode.l10n.t('Select where to create the "{0}" folder', name),
      openLabel: vscode.l10n.t('Create here'),
      canSelectFiles: false,
      canSelectFolders: true,
      defaultUri: await defaultParent(),
    })) ?? [];
  if (!parent) return undefined;

  const uri = vscode.Uri.joinPath(parent, name, 'SKILL.md');
  if (await exists(uri)) {
    void vscode.window.showErrorMessage(vscode.l10n.t('{0} already exists.', `${name}/SKILL.md`));
    return undefined;
  }
  await vscode.workspace.fs.writeFile(uri, new TextEncoder().encode(`---\nname: ${name}\ndescription: ""\n---\n`));
  return vscode.workspace.openTextDocument(uri);
}

async function defaultParent(): Promise<vscode.Uri | undefined> {
  const root = vscode.workspace.workspaceFolders?.[0]?.uri;
  if (!root) return undefined;
  const skills = vscode.Uri.joinPath(root, '.claude', 'skills');
  return (await exists(skills)) ? skills : root;
}

async function exists(uri: vscode.Uri): Promise<boolean> {
  try {
    await vscode.workspace.fs.stat(uri);
    return true;
  } catch {
    return false;
  }
}
