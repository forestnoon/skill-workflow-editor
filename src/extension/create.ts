import * as vscode from 'vscode';

/** Agent Skillsの仕様で定められた、nameの形式。 */
const NAME_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** Skill名のフォルダーとSKILL.mdを作る。取り消された場合はundefinedを返す。 */
export async function createSkill(): Promise<vscode.TextDocument | undefined> {
  const name = await vscode.window.showInputBox({
    title: '新しいSkillを作成',
    prompt: 'Skillの名前（フォルダーの名前にもなります）',
    placeHolder: '例：expense-approval',
    validateInput: (value) =>
      NAME_PATTERN.test(value) && value.length <= 64
        ? undefined
        : '小文字の英数字とハイフンで、64文字以内で入力してください。',
  });
  if (!name) return undefined;

  const [parent] =
    (await vscode.window.showOpenDialog({
      title: `「${name}」フォルダーを作る場所を選択`,
      openLabel: 'ここに作成',
      canSelectFiles: false,
      canSelectFolders: true,
      defaultUri: await defaultParent(),
    })) ?? [];
  if (!parent) return undefined;

  const uri = vscode.Uri.joinPath(parent, name, 'SKILL.md');
  if (await exists(uri)) {
    void vscode.window.showErrorMessage(`${name}/SKILL.mdはすでにあります。`);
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
