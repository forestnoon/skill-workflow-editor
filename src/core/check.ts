import { END_ID, type Edge, type Problem, type Range, type SkillDocument } from './model';

const MAX_LINES = 500;
const TOP: Range = { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } };

/** SPEC.mdの「チェック項目」のうち、SKILL.md単体で判定できるものを調べる。 */
export function checkSkill(doc: SkillDocument): Problem[] {
  const problems: Problem[] = [];
  const report = (severity: Problem['severity']) => (code: string, message: string, range: Range, step?: string) =>
    problems.push({ code, severity, message, range, step });
  const error = report('error');
  const warning = report('warning');
  const info = report('info');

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

  if (doc.steps.length > 1 && !doc.edges.length && !doc.brokenLinks.length) {
    // すべてのステップに同じ警告を並べず、1つにまとめる。
    warning('no-connectors', 'ステップの進み先が、1つも書かれていません。', doc.steps[0]!.range);
  } else if (doc.steps.length && !doc.brokenLinks.length) {
    // リンク切れがあると到達可否を正しく判定できないため、先にリンクを直してもらう。
    const outgoing = (id: string) => doc.edges.filter((edge) => edge.from === id);
    const undecided = doc.steps.filter((step) => !outgoing(step.id).length).map((step) => step.id);
    const reachable = traverse([doc.steps[0]!.id], doc.edges, 'from', 'to');
    const finishable = traverse([END_ID, ...undecided], doc.edges, 'to', 'from');
    for (const { id, title, range } of doc.steps) {
      const edges = outgoing(id);
      if (!reachable.has(id)) {
        warning('unreachable-step', `「${title}」には、開始地点からたどり着けません。`, range, id);
      } else if (!edges.length) {
        info('undecided-step', `「${title}」の進み先が決まっていません。ここで終わる場合は「終了」につないでください。`, range, id);
      } else if (!finishable.has(id)) {
        warning('no-path-to-end', `「${title}」から終了までたどり着けません。`, range, id);
      }
      if (edges.length > 1 && edges.some((edge) => !edge.label)) {
        info('missing-condition', `「${title}」には、条件の書かれていない進み先があります。「条件 → [行き先](#…)」の形で書いてください。`, range, id);
      }
    }
  }

  if (doc.lineCount >= MAX_LINES) {
    warning('too-long', `${doc.lineCount}行あります。${MAX_LINES}行未満を目安に、参照資料への分割を検討してください。`, TOP);
  }

  return problems.sort((a, b) => a.range.start.line - b.range.start.line);
}

function traverse(starts: string[], edges: Edge[], source: 'from' | 'to', target: 'from' | 'to'): Set<string> {
  const visited = new Set(starts);
  // Setは反復中に追加された要素も訪れる。
  for (const id of visited) {
    for (const edge of edges) if (edge[source] === id) visited.add(edge[target]);
  }
  return visited;
}
