import { format, type Message } from './message';
import { END_ID, type Edge, type Problem, type Range, type SkillDocument, type Step } from './model';

const MAX_LINES = 500;
const TOP: Range = { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } };

/** SPEC.ja.mdの「チェック項目」のうち、SKILL.md単体で判定できるものを調べる。 */
export function checkSkill(doc: SkillDocument): Problem[] {
  const problems: Problem[] = [];
  const report = (severity: Problem['severity']) => (code: string, [template, ...args]: [string, ...Message['args']], range: Range, step?: string) =>
    problems.push({ code, severity, template, args, message: format({ template, args }), range, step });
  const error = report('error');
  const warning = report('warning');
  const info = report('info');

  if (doc.frontmatter?.error) {
    error('invalid-frontmatter', ['Cannot read the frontmatter: {0}', doc.frontmatter.error], doc.frontmatter.range);
  } else {
    const missing = (['name', 'description'] as const).filter((key) => !doc.frontmatter?.[key]);
    if (missing.length) {
      error('missing-frontmatter', ['The frontmatter is missing: {0}', missing.join(', ')], doc.frontmatter?.range ?? TOP);
    }
  }

  if (!doc.steps.length) {
    error('no-steps', ['There are no steps. Write an H2 heading that is not reserved.'], TOP);
  }

  const titles = new Set<string>();
  for (const step of doc.steps) {
    if (step.title.toLowerCase() === END_ID) {
      error('reserved-end', ['"{0}" represents the end of the flow and cannot be used as a step name.', step.title], step.range);
    }
    if (titles.has(step.title)) {
      error('duplicate-step', ['The step "{0}" appears more than once.', step.title], step.range);
    }
    titles.add(step.title);
  }

  const names = new Set<string>();
  for (const section of doc.reserved) {
    if (names.has(section.name)) {
      error('duplicate-reserved', ['The reserved heading "{0}" appears more than once.', section.name], section.range);
    }
    names.add(section.name);
  }

  for (const link of doc.brokenLinks) {
    error('broken-link', ['The linked step "#{0}" does not exist.', link.target], link.range);
  }

  if ((doc.steps.length > 1 || doc.steps.some(isProcedure)) && !doc.edges.length && !doc.brokenLinks.length) {
    // すべてのステップに同じ警告を並べず、1つにまとめる。
    warning('no-connectors', ['No step says what comes next.'], doc.steps[0]!.range);
  } else if (doc.steps.length && !doc.brokenLinks.length) {
    // リンク切れがあると到達可否を正しく判定できないため、先にリンクを直してもらう。
    const outgoing = (id: string) => doc.edges.filter((edge) => edge.from === id);
    const undecided = doc.steps.filter((step) => !outgoing(step.id).length).map((step) => step.id);
    const reachable = traverse([doc.steps[0]!.id], doc.edges, 'from', 'to');
    const finishable = traverse([END_ID, ...undecided], doc.edges, 'to', 'from');
    for (const { id, title, range } of doc.steps) {
      const edges = outgoing(id);
      if (!reachable.has(id)) {
        warning('unreachable-step', ['"{0}" cannot be reached from the start.', title], range, id);
      } else if (!edges.length) {
        info('undecided-step', ['"{0}" has no next step. If the flow ends here, link it to [End](#end).', title], range, id);
      } else if (!finishable.has(id)) {
        warning('no-path-to-end', ['"{0}" never reaches the end.', title], range, id);
      }
      if (edges.length > 1 && edges.some((edge) => !edge.label)) {
        info('missing-condition', ['"{0}" has a next step without a condition. Write it as "condition → [step](#…)".', title], range, id);
      }
    }
  }

  for (const step of doc.steps) {
    for (const { path, range } of step.references.filter(({ asNext }) => asNext)) {
      info('file-as-next', ['"{0}" is a file, not a step. List files under "Read:" instead of "Next:".', path], range, step.id);
    }
  }

  for (const step of doc.steps) {
    for (const range of step.emptyAsks) {
      info('empty-ask', ['Write what to ask as a bulleted list below a line that says only "Ask the user:".'], range, step.id);
    }
  }

  if (doc.lineCount >= MAX_LINES) {
    warning('too-long', ['The file has {0} lines. Aim for fewer than {1} by moving details to reference files.', doc.lineCount, MAX_LINES], TOP);
  }

  return problems.sort((a, b) => a.range.start.line - b.range.start.line);
}

/** 1つのステップの中に、いくつもの手順がまとめて書かれているか。 */
function isProcedure({ details, content }: Step): boolean {
  return details.length > 1 || content.some((block) => block.kind === 'text' && /^\d/.test(block.marker ?? ''));
}

function traverse(starts: string[], edges: Edge[], source: 'from' | 'to', target: 'from' | 'to'): Set<string> {
  const visited = new Set(starts);
  // Setは反復中に追加された要素も訪れる。
  for (const id of visited) {
    for (const edge of edges) if (edge[source] === id) visited.add(edge[target]);
  }
  return visited;
}
