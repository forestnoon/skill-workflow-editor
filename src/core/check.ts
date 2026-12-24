import { END_ID, type Edge, type Problem, type Range, type SkillDocument } from './model';

const MAX_LINES = 500;
const TOP: Range = { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } };

/** SPEC.mdの「チェック項目」のうち、SKILL.md単体で判定できるものを調べる。 */
export function checkSkill(doc: SkillDocument): Problem[] {
  const problems: Problem[] = [];
  const error = (code: string, message: string, range: Range) =>
    problems.push({ code, severity: 'error', message, range });
  const warning = (code: string, message: string, range: Range) =>
    problems.push({ code, severity: 'warning', message, range });

  if (doc.frontmatter?.error) {
    error('invalid-frontmatter', `frontmatterを読み取れません：${doc.frontmatter.error}`, doc.frontmatter.range);
  } else {
    const missing = (['name', 'description'] as const).filter((key) => !doc.frontmatter?.[key]);
    if (missing.length) {
      error('missing-frontmatter', `frontmatterに${missing.join('と')}がありません。`, doc.frontmatter?.range ?? TOP);
    }
  }

  if (!doc.steps.length) {
    error('no-steps', 'ステップがありません。予約見出し以外のH2を書いてください。', TOP);
  }

  const titles = new Set<string>();
  for (const step of doc.steps) {
    if (step.title.toLowerCase() === END_ID) {
      error('reserved-end', '「End」は終了を表すため、ステップの名前に使えません。', step.range);
    }
    if (titles.has(step.title)) {
      error('duplicate-step', `ステップ「${step.title}」が重複しています。`, step.range);
    }
    titles.add(step.title);
  }

  const names = new Set<string>();
  for (const section of doc.reserved) {
    if (names.has(section.name)) {
      error('duplicate-reserved', `予約見出し「${section.name}」が重複しています。`, section.range);
    }
    names.add(section.name);
  }

  for (const link of doc.brokenLinks) {
    error('broken-link', `リンク先のステップ「#${link.target}」がありません。`, link.range);
  }

  // リンク切れがあると到達可否を正しく判定できないため、先にリンクを直してもらう。
  if (doc.steps.length && !doc.brokenLinks.length) {
    const reachable = traverse(doc.steps[0]!.id, doc.edges, 'from', 'to');
    const finishable = traverse(END_ID, doc.edges, 'to', 'from');
    for (const step of doc.steps) {
      if (!reachable.has(step.id)) {
        warning('unreachable-step', `「${step.title}」には、開始地点からたどり着けません。`, step.range);
      } else if (!finishable.has(step.id)) {
        warning('no-path-to-end', `「${step.title}」から終了までたどり着けません。`, step.range);
      }
    }
  }

  if (doc.lineCount >= MAX_LINES) {
    warning('too-long', `${doc.lineCount}行あります。${MAX_LINES}行未満を目安に、参照資料への分割を検討してください。`, TOP);
  }

  return problems.sort((a, b) => a.range.start.line - b.range.start.line);
}

function traverse(start: string, edges: Edge[], source: 'from' | 'to', target: 'from' | 'to'): Set<string> {
  const visited = new Set([start]);
  // Setは反復中に追加された要素も訪れる。
  for (const id of visited) {
    for (const edge of edges) if (edge[source] === id) visited.add(edge[target]);
  }
  return visited;
}
