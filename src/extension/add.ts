import * as vscode from 'vscode';
import {
  END_ID,
  EditError,
  START_ID,
  addBranch,
  addReference,
  addStep,
  parseSkill,
  validateStepTitle,
  type SkillDocument,
  type TextEdit,
} from '../core';

export type AddRequest =
  /** カードや「開始」の「+」ボタン。 */
  | { kind: 'menu'; target: string }
  /** 上部のボタン。 */
  | { kind: 'step' }
  | { kind: 'reference' };

export async function addFromPreview(uri: vscode.Uri, request: AddRequest): Promise<void> {
  try {
    if (request.kind === 'reference') await promptReference(uri);
    else if (request.kind === 'step') await promptPosition(uri);
    else if (request.target === START_ID) await promptStep(uri);
    else await promptMenu(uri, request.target);
  } catch (error) {
    if (!(error instanceof EditError)) throw error;
    void vscode.window.showErrorMessage(error.message);
  }
}

async function promptMenu(uri: vscode.Uri, step: string): Promise<void> {
  const title = titleOf(await read(uri), step);
  const selected = await vscode.window.showQuickPick(
    [
      { label: '$(add) ステップを追加', detail: 'このステップの次に、新しいステップを置く', run: () => promptStep(uri, step) },
      { label: '$(git-branch) 分岐を追加', detail: '条件に応じて進む先を加える', run: () => promptBranch(uri, step) },
      { label: '$(file) 参照資料を追加', detail: 'このステップで使うファイルへのリンクを加える', run: () => promptReference(uri, step) },
    ],
    { title: `「${title}」に追加` },
  );
  await selected?.run();
}

async function promptPosition(uri: vscode.Uri): Promise<void> {
  const { steps } = await read(uri);
  if (!steps.length) return promptStep(uri);
  const selected = await vscode.window.showQuickPick(
    [
      ...steps.map((step) => ({ label: `「${step.title}」の次`, id: step.id as string | undefined })).reverse(),
      { label: '先頭', id: undefined },
    ],
    { title: 'ステップを追加', placeHolder: '追加する位置を選んでください' },
  );
  if (selected) await promptStep(uri, selected.id);
}

async function promptStep(uri: vscode.Uri, after?: string): Promise<void> {
  const source = (await vscode.workspace.openTextDocument(uri)).getText();
  const title = await vscode.window.showInputBox({
    title: 'ステップを追加',
    prompt: '「内容を確認する」のように、何をするかが分かる名前を入力してください',
    validateInput: (value) => validateStepTitle(source, value),
  });
  if (title === undefined) return;

  const doc = await read(uri);
  let condition: string | undefined;
  if (after !== undefined && !doc.edges.some((edge) => edge.from === after && edge.auto)) {
    condition = await promptCondition(`「${titleOf(doc, after)}」から「${title.trim()}」へ進む条件を入力してください`);
    if (condition === undefined) return;
  }
  await apply(uri, (text) => addStep(text, { after, title, condition }));
}

async function promptBranch(uri: vscode.Uri, from: string): Promise<void> {
  const doc = await read(uri);
  const selected = await vscode.window.showQuickPick(
    [
      ...doc.steps.map((step) => ({ label: step.title, id: step.id, description: step.id === from ? 'このステップをやり直す' : '' })),
      { label: '終了', id: END_ID, description: '' },
    ],
    { title: `「${titleOf(doc, from)}」に分岐を追加`, placeHolder: '進む先を選んでください' },
  );
  if (!selected) return;
  const label = await promptCondition(`「${titleOf(doc, from)}」から「${selected.label}」へ進む条件を入力してください`);
  if (label !== undefined) await apply(uri, (text) => addBranch(text, { from, to: selected.id, label }));
}

async function promptReference(uri: vscode.Uri, step?: string): Promise<void> {
  if (uri.scheme === 'untitled') throw new EditError('参照資料を追加する前に、ファイルを保存してください。');
  const folder = vscode.Uri.joinPath(uri, '..');
  const [file] = (await vscode.window.showOpenDialog({ title: '参照資料を選択', openLabel: '追加', defaultUri: folder })) ?? [];
  if (!file) return;

  const path = relativePath(folder, file);
  if (!path) throw new EditError('Skillと一緒に配布できるよう、SKILL.mdと同じフォルダー以下のファイルを選んでください。');
  if (file.toString() === uri.toString()) throw new EditError('このファイル自身は参照資料にできません。');

  const name = path.split('/').at(-1)!;
  const label = await vscode.window.showInputBox({
    title: '参照資料を追加',
    prompt: '図に表示する資料の名前を入力してください',
    value: name.replace(/(.)\.[^.]+$/, '$1'),
    validateInput: (value) => (value.trim() ? undefined : '名前を入力してください。'),
  });
  if (label !== undefined) await apply(uri, (text) => addReference(text, { step, path, label }));
}

function promptCondition(prompt: string): Thenable<string | undefined> {
  return vscode.window.showInputBox({
    title: '条件',
    prompt,
    placeHolder: '例：不備がある',
    validateInput: (value) => (value.trim() ? undefined : '条件を入力してください。'),
  });
}

/** 入力中に文章が変わっていてもよいよう、書き込む直前の内容から編集を求める。 */
async function apply(uri: vscode.Uri, build: (source: string) => TextEdit): Promise<void> {
  const document = await vscode.workspace.openTextDocument(uri);
  const { start, end, text } = build(document.getText());
  const edit = new vscode.WorkspaceEdit();
  edit.replace(uri, new vscode.Range(document.positionAt(start), document.positionAt(end)), text);
  if (!(await vscode.workspace.applyEdit(edit))) throw new EditError('ファイルを編集できませんでした。');

  // 加えた行の末尾にカーソルを置き、すぐに続きを書けるようにする。
  const position = document.positionAt(start + text.trimEnd().length);
  const visible = vscode.window.visibleTextEditors.find((editor) => editor.document === document);
  const editor = await vscode.window.showTextDocument(document, {
    viewColumn: visible?.viewColumn ?? vscode.ViewColumn.One,
    selection: new vscode.Range(position, position),
  });
  editor.revealRange(new vscode.Range(position, position), vscode.TextEditorRevealType.InCenterIfOutsideViewport);
}

async function read(uri: vscode.Uri): Promise<SkillDocument> {
  return parseSkill((await vscode.workspace.openTextDocument(uri)).getText());
}

function titleOf(doc: SkillDocument, id: string): string {
  const step = doc.steps.find((candidate) => candidate.id === id);
  if (!step) throw new EditError('対象のステップが見つかりません。図が更新されてから、もう一度お試しください。');
  return step.title;
}

function relativePath(folder: vscode.Uri, file: vscode.Uri): string | undefined {
  if (folder.scheme !== file.scheme || folder.authority !== file.authority) return undefined;
  const base = `${folder.path.replace(/\/$/, '')}/`;
  // Windowsでは、ドライブ文字の大文字と小文字が揃わないことがある。
  const matches = /^\/[a-z]:/i.test(base)
    ? file.path.toLowerCase().startsWith(base.toLowerCase())
    : file.path.startsWith(base);
  return matches ? file.path.slice(base.length) : undefined;
}
