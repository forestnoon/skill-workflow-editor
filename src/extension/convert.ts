import { homedir } from 'node:os';
import * as vscode from 'vscode';

const SKILL_NAME = 'convert-skill-to-workflow';
/** 前回選ばれた追加先を覚えておくための名前。 */
const LAST_FOLDER = 'conversionSkillFolder';

/**
 * 書き直し用のSkillをAIツールから使える場所に置き、AIへの頼み方をクリップボードに入れる。
 * AIへの依頼は、使う人のAIツールに貼り付けて行ってもらう。
 */
export async function convertSkill(document: vscode.TextDocument, context: vscode.ExtensionContext): Promise<void> {
  // AIは保存されたファイルを読むため、画面だけにある変更は伝わらない。
  if (document.uri.scheme !== 'file' || document.isDirty) {
    void vscode.window.showWarningMessage(vscode.l10n.t('Save the file on your computer before converting it with AI.'));
    return;
  }

  const bundled = vscode.Uri.joinPath(context.extensionUri, 'skills', SKILL_NAME);
  try {
    const skill = await prepareSkill(document, bundled, context.globalState);
    if (!skill) return;
    const guide = vscode.Uri.joinPath(skill, 'SKILL.md').fsPath;
    // 追加したばかりのSkillをAIツールがまだ認識していなくても使えるよう、場所も伝える。
    await vscode.env.clipboard.writeText(
      vscode.l10n.t('Follow the instructions in "{0}" and rewrite this skill so that it can be shown as a workflow diagram: "{1}".', guide, document.uri.fsPath),
    );
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    void vscode.window.showErrorMessage(vscode.l10n.t('Could not add the conversion skill: {0}', reason));
    return;
  }
  void vscode.window.showInformationMessage(vscode.l10n.t('Copied a request. Paste it into your AI tool.'));
}

/** 使える場所にあるSkillのフォルダーを返す。なければ追加し、取り消された場合はundefinedを返す。 */
async function prepareSkill(document: vscode.TextDocument, bundled: vscode.Uri, state: vscode.Memento): Promise<vscode.Uri | undefined> {
  const project = vscode.workspace.getWorkspaceFolder(document.uri)?.uri;
  const inProject = project && vscode.Uri.joinPath(project, '.claude', 'skills');
  const inHome = vscode.Uri.joinPath(vscode.Uri.file(homedir()), '.claude', 'skills');
  const last = state.get<string>(LAST_FOLDER);

  for (const folder of [inProject, inHome, last ? vscode.Uri.file(last) : undefined]) {
    const existing = folder && vscode.Uri.joinPath(folder, SKILL_NAME);
    if (existing && (await read(vscode.Uri.joinPath(existing, 'SKILL.md'))) !== undefined) return refresh(existing, bundled);
  }

  const folder = await chooseFolder(inProject, inHome);
  if (!folder) return undefined;
  const target = vscode.Uri.joinPath(folder, SKILL_NAME);
  if ((await read(vscode.Uri.joinPath(target, 'SKILL.md'))) !== undefined) return refresh(target, bundled);
  await vscode.workspace.fs.copy(bundled, target);
  await state.update(LAST_FOLDER, folder.fsPath);
  return target;
}

async function chooseFolder(inProject: vscode.Uri | undefined, inHome: vscode.Uri): Promise<vscode.Uri | undefined> {
  const { t } = vscode.l10n;
  const items: (vscode.QuickPickItem & { folder?: vscode.Uri })[] = [
    ...(inProject ? [{ label: t('This project'), description: inProject.fsPath, folder: inProject }] : []),
    { label: t('All projects'), description: inHome.fsPath, folder: inHome },
    { label: t('Another folder…'), description: t('For AI tools that keep skills somewhere else') },
  ];
  const picked = await vscode.window.showQuickPick(items, {
    title: t('Convert with AI'),
    placeHolder: t('Choose where to add the skill that tells the AI how to convert.'),
  });
  if (!picked || picked.folder) return picked?.folder;
  const [folder] = (await vscode.window.showOpenDialog({ openLabel: t('Add here'), canSelectFiles: false, canSelectFolders: true })) ?? [];
  return folder;
}

/** 前に追加したものが同梱のものと違えば、更新するかを尋ねる。手を加えている場合があるため、黙って上書きしない。 */
async function refresh(existing: vscode.Uri, bundled: vscode.Uri): Promise<vscode.Uri | undefined> {
  if (await isSame(existing, bundled)) return existing;
  const update = vscode.l10n.t('Update');
  const keep = vscode.l10n.t('Use as is');
  const picked = await vscode.window.showWarningMessage(
    vscode.l10n.t('The conversion skill in "{0}" differs from the one in this extension. Update it? Any changes you made to it will be lost.', existing.fsPath),
    { modal: true },
    update,
    keep,
  );
  if (picked === update) await vscode.workspace.fs.copy(bundled, existing, { overwrite: true });
  return picked ? existing : undefined;
}

/** 同梱のファイルが、すべて同じ内容で置かれているか。 */
async function isSame(existing: vscode.Uri, bundled: vscode.Uri): Promise<boolean> {
  for (const [name, type] of await vscode.workspace.fs.readDirectory(bundled)) {
    const [mine, theirs] = [vscode.Uri.joinPath(existing, name), vscode.Uri.joinPath(bundled, name)];
    const same = type === vscode.FileType.Directory ? await isSame(mine, theirs) : (await read(mine)) === (await read(theirs));
    if (!same) return false;
  }
  return true;
}

/** ファイルの内容。Gitが改行を変えることがあるため、LFに揃える。ファイルがなければundefined。 */
async function read(uri: vscode.Uri): Promise<string | undefined> {
  try {
    return new TextDecoder().decode(await vscode.workspace.fs.readFile(uri)).replace(/\r\n/g, '\n');
  } catch {
    return undefined;
  }
}
