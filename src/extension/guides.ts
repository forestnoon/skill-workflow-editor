import * as vscode from 'vscode';
import { isGuide, parseGuide, type Guides, type SkillDocument } from '../core';

/** 図に必要なのは題名と見出しだけなので、極端に大きなファイルは読まない。 */
const MAX_BYTES = 1024 * 1024;

export const guideUri = (skill: vscode.Uri, path: string) => vscode.Uri.joinPath(skill, '..', path);

/** ステップから参照しているMarkdownの資料を読む。編集中のものは、保存前の内容を使う。 */
export async function readGuides(skill: vscode.Uri, doc: SkillDocument): Promise<Guides> {
  // 保存していないSKILL.mdには、資料を探す場所がない。
  if (skill.scheme === 'untitled') return new Map();
  const paths = [...new Set(doc.steps.flatMap((step) => step.references.map(({ path }) => path)).filter(isGuide))];
  const guides = await Promise.all(
    paths.map(async (path) => {
      const uri = guideUri(skill, path);
      const opened = vscode.workspace.textDocuments.find((document) => document.uri.toString() === uri.toString());
      if (opened) return [[path, parseGuide(opened.getText())] as const];
      try {
        const { size } = await vscode.workspace.fs.stat(uri);
        if (size > MAX_BYTES) return [];
        return [[path, parseGuide(new TextDecoder().decode(await vscode.workspace.fs.readFile(uri)))] as const];
      } catch {
        return [[path, undefined] as const];
      }
    }),
  );
  return new Map(guides.flat());
}
