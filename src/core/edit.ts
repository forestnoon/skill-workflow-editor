import GithubSlugger from 'github-slugger';
import { isMap, parseDocument, stringify } from 'yaml';
import { encodeValue, fieldBlock, findPair, type FieldBlock } from './fields';
import { WORDING } from './language';
import { format, type Message } from './message';
import { END_ID, RESERVED_HEADINGS, type ReservedName, type SkillDocument } from './model';
import { analyzeSkill, conditionOf, decode, inlineText, normalizePath, walk, type Analysis, type Section } from './parse';
import { contentOf, isBulletList, isLead, lineStart, normalize, regionOf, wholeContentOf, leadOf } from './region';

/** 元の文章のstartからendまでをtextに置き換える編集。 */
export interface TextEdit {
  start: number;
  end: number;
  text: string;
}

/** 利用者にそのまま見せられる、編集できない理由。 */
export class EditError extends Error implements Message {
  readonly args: Message['args'];

  constructor(
    readonly template: string,
    ...args: Message['args']
  ) {
    super(format({ template, args }));
    this.args = args;
  }
}

const BROKEN_STRUCTURE = 'Not applied, because it would break the Markdown structure. Check for unclosed code blocks and similar issues.';
const BROKEN_FRONTMATTER = 'Not applied, because the frontmatter cannot be read. Fix it in the Markdown file.';
const STEP_NOT_FOUND = 'The step was not found. Wait for the view to update, then try again.';

type Escape = (text: string) => string;

export function applyTextEdit(source: string, { start, end, text }: TextEdit): string {
  return source.slice(0, start) + text + source.slice(end);
}

// ---- 基本情報 ----

/** 該当する値だけを書き換え、ほかの項目やコメントには触れない。 */
export function setFrontmatter(source: string, key: 'name' | 'description', value: string): TextEdit {
  const scalar = stringify(value.trim().replace(/\s*\n\s*/g, ' '), { lineWidth: 0 }).trimEnd();
  const block = readableBlock(source);
  if (!block) return difference(source, withFrontmatter(source, `${key}: ${scalar}`));

  const { start, end } = block;
  const range = findPair(block, key)?.value?.range;
  if (range) {
    const raw = source.slice(start + range[0], start + range[1]);
    const prefix = /\s/.test(source[start + range[0] - 1]!) ? '' : ' ';
    return difference(
      source,
      source.slice(0, start + range[0]) + prefix + scalar + source.slice(start + range[0] + raw.trimEnd().length),
    );
  }
  const offset = key === 'name' ? start : end;
  return difference(source, splice(source, offset, `${key}: ${scalar}${eol(source)}`));
}

/** nameとdescription以外の項目を加える。 */
export function addField(source: string, key: string, value: string): TextEdit {
  const name = key.trim();
  if (!name) throw new EditError('Enter a field name.');
  if (!/^[\p{L}\p{N}_][\p{L}\p{N}_.-]*$/u.test(name)) {
    throw new EditError('Field names can only contain letters, numbers, "-", "_", and ".".');
  }
  if (name === 'name' || name === 'description') throw new EditError('Use the dedicated input for "{0}".', name);
  if (!value.trim()) throw new EditError('Enter a value.');
  const block = readableBlock(source);
  if (block && findPair(block, name)) throw new EditError('"{0}" already exists.', name);
  return setField(source, name, value);
}

/** nameとdescription以外の項目を書き換える。値を空にすると、項目ごと取り除く。 */
export function setField(source: string, key: string, value: string): TextEdit {
  const block = readableBlock(source);
  const pair = block && findPair(block, key);
  if (!value.trim() && !pair) return difference(source, source);

  const text = pair ? block.text.slice(pair.value?.range?.[0] ?? 0, pair.value?.range?.[1] ?? 0) : '';
  const encoded = encodeValue(value, { nested: key === 'metadata', prose: /^[|>]/.test(text) });
  const written = parseDocument(`x:${encoded}`);
  if (key === 'metadata' && value.trim() && !isMap(written.get('x'))) {
    throw new EditError('Enter metadata as one "author: name" pair per line, with a space after the colon.');
  }

  const newline = eol(source);
  const line = `${key}:${encoded}`.replace(/\n/g, newline);
  let result: string;
  if (!block) result = withFrontmatter(source, line);
  else if (!pair) result = splice(source, block.end, line + newline);
  else {
    const keyEnd = block.start + pair.key.range![1];
    const end = block.start + (pair.value?.range?.[1] ?? pair.key.range![1]);
    const valueEnd = keyEnd + source.slice(keyEnd, end).trimEnd().length;
    if (value.trim()) {
      result = source.slice(0, keyEnd) + line.slice(key.length) + source.slice(Math.max(valueEnd, source.indexOf(':', keyEnd) + 1));
    } else {
      result = source.slice(0, lineStart(source, block.start + pair.key.range![0])) + source.slice(source.indexOf('\n', valueEnd) + 1);
    }
  }

  // ほかの項目が変わらず、この項目だけが意図した値になったことを確かめる。
  const values = (target: FieldBlock | undefined): Record<string, unknown> => ({ ...(target?.doc.toJS() as object | null) });
  const expected = values(block);
  if (value.trim()) expected[key] = (written.toJS() as { x: unknown }).x;
  else delete expected[key];
  const after = fieldBlock(result, analyzeSkill(result).root);
  if (!after || after.doc.errors.length || JSON.stringify(values(after)) !== JSON.stringify(expected)) {
    throw new EditError('Not applied, because it would affect other frontmatter fields. Edit the Markdown file instead.');
  }
  return difference(source, result);
}

function readableBlock(source: string): FieldBlock | undefined {
  const { doc, root } = analyzeSkill(source);
  if (doc.frontmatter?.error) throw new EditError(BROKEN_FRONTMATTER);
  return fieldBlock(source, root);
}

function withFrontmatter(source: string, line: string): string {
  const newline = eol(source);
  return ['---', line, '---'].join(newline) + newline + (source.trim() ? newline + source : '');
}

/** 図のタイトルになるH1を書き換える。空にすると取り除く。 */
export function setTitle(source: string, value: string): TextEdit {
  const title = singleLine(value);
  const before = analyzeSkill(source);
  const { titleNode, root } = before;
  return attempt(
    source,
    (escape) => {
      const heading = `# ${escape(title)}`;
      if (titleNode) {
        const { start, end } = titleNode.position!;
        return title
          ? source.slice(0, start.offset) + heading + source.slice(end.offset)
          : removeRange(source, start.offset!, end.offset!);
      }
      if (!title) return source;
      const first = root.children.find((node) => node.type !== 'yaml');
      return first
        ? insertBefore(source, first.position!.start.offset!, heading)
        : insertBlock(source, source.trimEnd().length, heading);
    },
    (after) =>
      (after.titleNode ? inlineText(after.titleNode) : '') === title && sameFlow(before.doc, after.doc),
    'A heading with the same name exists, or the title contains characters that cannot be used.',
  );
}

// ---- 予約見出し ----

/** 内容を空にすると、見出しごと取り除く。 */
export function setSection(source: string, name: ReservedName, value: string): TextEdit {
  const content = normalize(value);
  const before = analyzeSkill(source);
  const find = ({ sections }: Analysis) => sections.find((section) => section.reserved === name);
  const section = find(before);
  const text = content.replace(/\n/g, eol(source));

  return attempt(
    source,
    () => {
      if (!section) return content ? insertSection(source, before, name, text) : source;
      if (!content) return removeRange(source, section.heading.position!.start.offset!, endOf(section));
      const headingEnd = section.heading.position!.end.offset!;
      return section.body.length
        ? source.slice(0, lineStart(source, section.body[0]!.position!.start.offset!)) + text + source.slice(endOf(section))
        : insertBlock(source, headingEnd, text);
    },
    (after, result) => {
      const changed = find(after);
      return (
        sameFlow(before.doc, after.doc) &&
        after.sections.length === before.sections.length + Number(!section && !!content) - Number(!!section && !content) &&
        (changed ? wholeContentOf(result, changed) : '') === content
      );
    },
    reasonFor(content),
  );
}

function insertSection(source: string, { sections }: Analysis, name: ReservedName, text: string): string {
  const heading = `## ${name[0]!.toUpperCase()}${name.slice(1)}`;
  const block = `${heading}${eol(source).repeat(2)}${text}`;
  const later = RESERVED_HEADINGS.slice(RESERVED_HEADINGS.indexOf(name) + 1);
  const lastStep = sections.findLastIndex((section) => section.stepId !== undefined);
  const next =
    name === 'overview'
      ? sections[0]
      : sections.slice(lastStep + 1).find((section) => section.reserved && later.includes(section.reserved));
  return next
    ? insertBefore(source, next.heading.position!.start.offset!, block)
    : insertBlock(source, source.trimEnd().length, block);
}

// ---- ステップ ----

export function unusedStepTitle(source: string): string {
  const { anchors } = analyzeSkill(source);
  const { newStep } = WORDING;
  let count = 1;
  while (anchors.has(slug(newStep(count)))) count++;
  return newStep(count);
}

/**
 * afterのステップの次（省くと先頭）に、ステップを加える。
 */
export function addStep(source: string, options: { after?: string; title: string }): TextEdit {
  const title = options.title.trim();
  const before = analyzeSkill(source);
  checkStepTitle(title, before.anchors);
  const id = slug(title);
  const { steps } = before.doc;
  const after = options.after === undefined ? undefined : findStep(before, options.after);
  const index = after ? steps.findIndex((step) => step.id === after.stepId) + 1 : 0;
  const ids = steps.map((step) => step.id).toSpliced(index, 0, id);

  return attempt(
    source,
    (escape) => {
      const block = `## ${escape(title)}`;
      return after ? insertBlock(source, endOf(after), block) : insertFirstStep(source, before, block);
    },
    ({ doc }) =>
      same(doc.steps.map((step) => step.id), ids) &&
      doc.steps[index]!.title === title &&
      preserves(before.doc, doc),
  );
}

/** 見出しを書き換え、このステップへのリンクもすべて張り替える。 */
export function renameStep(source: string, id: string, value: string): TextEdit {
  const title = value.trim();
  const before = analyzeSkill(source);
  const { heading } = findStep(before, id);
  checkStepTitle(title, new Set([...before.anchors].filter((anchor) => anchor !== id)));

  const titles = before.doc.steps.map((step) => (step.id === id ? title : step.title));
  return attempt(
    source,
    (escape) => {
      const { start, end } = heading.position!;
      return replaceRanges(source, [
        { start: start.offset!, end: end.offset!, text: `## ${escape(title)}` },
        ...retarget(source, before, id, slug(title), escape(title)),
      ]);
    },
    ({ doc }) =>
      same(doc.steps.map((step) => step.title), titles) &&
      doc.steps.some((step) => step.id === slug(title)) &&
      doc.brokenLinks.length <= before.doc.brokenLinks.length,
  );
}

/** 末尾の進み先のリストを除いた、ステップの内容を書き換える。 */
export function setStepContent(source: string, id: string, value: string): TextEdit {
  const content = normalize(value);
  const before = analyzeSkill(source);
  const { headingEnd, content: range, connectors, lead, asks } = regionOf(source, findStep(before, id));
  const newline = eol(source);
  const last = analyzeSkill(`## x\n\n${content}\n`).sections[0]?.body.at(-1);
  // 進み先のリストは直前の箇条書きとつながってしまうため、間に1行を置く。
  const separate = connectors.length && last && isBulletList(last) && !lead && !asks;
  const text = content.replace(/\n/g, newline) + (separate ? newline.repeat(2) + leadOf(before) : '');

  return attempt(
    source,
    () => {
      if (!range) return content ? insertBlock(source, headingEnd, text) : source;
      if (!content) return source.slice(0, headingEnd) + source.slice(range.end);
      const rest = source.slice(range.end);
      // 箇条書きの途中で内容と進み先が分かれている場合も、進み先が内容に取り込まれないようにする。
      const gap = /^[ \t]*\r?\n[ \t]*\S/.test(rest) ? newline : '';
      return source.slice(0, range.start) + text + gap + rest;
    },
    (after, result) =>
      after.sections.length === before.sections.length &&
      sameFlow(before.doc, after.doc, id) &&
      contentOf(result, findStep(after, id)) === content &&
      same(askLines(result, after, id), asks?.lines ?? []) &&
      same(connectorKeys(result, after, id), connectorKeys(source, before, id)),
    reasonFor(content),
  );
}

/** ユーザーに確認することを、1行に1つずつ書いた値で置き換える。空にすると、「Ask the user:」の行ごと取り除く。 */
export function setAsks(source: string, id: string, value: string): TextEdit {
  const lines = value.split('\n').map((line) => line.trim().replace(/^(?:[-*+]|\d+[.)])(?:\s+|$)/, '')).filter(Boolean);
  const before = analyzeSkill(source);
  const section = findStep(before, id);
  const { headingEnd, content, connectors, lead, asks } = regionOf(source, section);
  const newline = eol(source);
  const list = lines.map((line) => `- ${line}`).join(newline);
  const contentEnd = content?.end ?? headingEnd;
  // 進み先のリストとつながってしまわないよう、間に1行を置く。
  const separator = connectors.length && !lead ? newline.repeat(2) + leadOf(before) : '';

  return attempt(
    source,
    () => {
      if (asks) return lines.length ? source.slice(0, asks.listStart) + list + source.slice(asks.end) : source.slice(0, contentEnd) + source.slice(asks.end);
      return lines.length ? insertBlock(source, contentEnd, WORDING.ask + newline.repeat(2) + list + separator) : source;
    },
    (after, result) =>
      after.sections.length === before.sections.length &&
      sameFlow(before.doc, after.doc, id) &&
      contentOf(result, findStep(after, id)) === contentOf(source, section) &&
      same(askLines(result, after, id), lines) &&
      same(connectorKeys(result, after, id), connectorKeys(source, before, id)),
    reasonFor(list),
  );
}

/**
 * ステップを取り除く。進み先が1つに決まるステップなら、そのステップへのリンクを次の行き先へつなぎ替える。
 * 決まらなければ、条件なしのリンクは一緒に取り除き、条件付きのリンクは行き先を選び直せるように残す。
 */
export function removeStep(source: string, id: string): TextEdit {
  const next = onlySuccessor(analyzeSkill(source).doc, id);
  const base = next ? source : removePlainLinksTo(source, id);
  const before = analyzeSkill(base);
  const section = findStep(before, id);
  const removed = removeRange(base, section.heading.position!.start.offset!, endOf(section));
  const after = analyzeSkill(removed);
  const result =
    next && !after.anchors.has(id)
      ? replaceRanges(removed, retarget(removed, after, id, next, escapeMarkdown(titleOf(before, next)), titleOf(before, id)))
      : removed;

  const titles = before.sections.filter((other) => other !== section).map((other) => inlineText(other.heading));
  if (!same(analyzeSkill(result).sections.map((other) => inlineText(other.heading)), titles)) {
    throw new EditError(BROKEN_STRUCTURE);
  }
  return difference(source, result);
}

function removePlainLinksTo(source: string, id: string): string {
  const analysis = analyzeSkill(source);
  for (const { id: from } of analysis.doc.steps) {
    const index = from === id ? -1 : connectorKeys(source, analysis, from).indexOf(connectorKey('', id));
    if (index >= 0) return removePlainLinksTo(applyTextEdit(source, removeConnector(source, { from, index })), id);
  }
  return source;
}

/** 取り除いたときに、行き先を選び直す必要があるリンクの数。 */
export function countOrphanedLinks(source: string, id: string): number {
  const { doc } = analyzeSkill(source);
  if (onlySuccessor(doc, id)) return 0;
  const rest = analyzeSkill(removePlainLinksTo(source, id)).doc;
  return rest.edges.filter((edge) => edge.to === id && edge.from !== id).length;
}

function onlySuccessor(doc: SkillDocument, id: string): string | undefined {
  const targets = new Set(doc.edges.filter((edge) => edge.from === id && edge.to !== id).map((edge) => edge.to));
  return targets.size === 1 ? [...targets][0] : undefined;
}

// ---- 進み先 ----

/** 条件なしの進み先を加える。条件は、加えたあとにupdateConnectorで書く。 */
export function addConnector(source: string, { from, to }: { from: string; to: string }): TextEdit {
  const before = analyzeSkill(source);
  const section = findStep(before, from);
  if (to !== END_ID) findStep(before, to);
  if (hasEdge(before.doc, from, to, '')) throw new EditError('"{0}" is already a next step.', titleOf(before, to));
  return attempt(
    source,
    (escape) => appendConnector(source, before, section, link(titleOf(before, to), `#${to}`, escape)),
    ({ doc }) =>
      sameFlow(before.doc, doc, from) && preserves(before.doc, doc) && hasEdge(doc, from, to, ''),
  );
}

/** labelを空にすると、条件なしの進み先になる。 */
export function updateConnector(
  source: string,
  options: { from: string; index: number; to: string; label: string },
): TextEdit {
  const { from, index, to } = options;
  const label = singleLine(options.label);
  const before = analyzeSkill(source);
  const connector = findConnector(source, before, from, index);
  const keys = connectorKeys(source, before, from);
  const expected = keys.with(index, connectorKey(label, to));
  if (keys.toSpliced(index, 1).includes(connectorKey(label, to))) throw new EditError('The same condition and next step already exist.');
  // 条件を変えていなければ、太字などの書式を残す。
  const { conditionRange, item, link: node } = connector;
  const unchanged = (connector.condition ?? connector.label) === label;
  const raw = source.slice(conditionRange.start, conditionRange.end);

  return attempt(
    source,
    (escape) =>
      source.slice(0, item.children[0]!.position!.start.offset) +
      (label && `${unchanged ? raw : escape(label)} → `) +
      link(titleOf(before, to), `#${to}`, escape) +
      source.slice(node.position!.end.offset),
    (after, result) => sameFlow(before.doc, after.doc, from) && same(connectorKeys(result, after, from), expected),
  );
}

/** 進み先が1つも書かれていないSkillで、すべてのステップを書いた順につなぎ、最後を終了につなぐ。 */
export function connectInOrder(source: string): TextEdit {
  const before = analyzeSkill(source);
  const { steps, edges } = before.doc;
  if (edges.length) throw new EditError('Cannot connect all steps at once, because some next steps are already written.');
  const targets = steps.map((_, index) => steps[index + 1]?.id ?? END_ID);
  return attempt(
    source,
    (escape) =>
      // 後ろから書き加えて、前のステップの位置がずれないようにする。
      steps.reduceRight(
        (text, step, index) =>
          appendConnector(text, before, findStep(before, step.id), link(titleOf(before, targets[index]!), `#${targets[index]}`, escape)),
        source,
      ),
    ({ doc }) =>
      preserves(before.doc, doc) &&
      doc.edges.length === steps.length &&
      steps.every((step, index) => hasEdge(doc, step.id, targets[index]!, '')),
  );
}

export function removeConnector(source: string, options: { from: string; index: number }): TextEdit {
  const { from, index } = options;
  const before = analyzeSkill(source);
  const { item } = findConnector(source, before, from, index);
  const { connectors, content, asks, headingEnd } = regionOf(source, findStep(before, from));
  const next = connectors[index + 1]?.item;

  return attempt(
    source,
    () =>
      index === 0 && next
        ? source.slice(0, lineStart(source, item.position!.start.offset!)) +
          source.slice(lineStart(source, next.position!.start.offset!))
        : source.slice(0, connectors[index - 1]?.item.position!.end.offset ?? asks?.end ?? content?.end ?? headingEnd) +
          source.slice(item.position!.end.offset),
    (after, result) =>
      sameFlow(before.doc, after.doc, from) &&
      same(connectorKeys(result, after, from), connectorKeys(source, before, from).toSpliced(index, 1)),
  );
}

// ---- 参照資料 ----

/**
 * 参照資料を加える。どのファイルを読むのかが文章からも分かるよう、パスをそのままリンクの文言にする。
 * 仕様で実行用と決まっているscripts/のファイルは、中身を読む資料と区別して「Run:」と書く。
 * stepを省くとReferencesに書き、見出しがなければ末尾に作る。
 */
export function addReference(source: string, options: { step?: string; path: string }): TextEdit {
  const path = normalizePath(options.path);
  const before = analyzeSkill(source);
  const url = encodePath(path);

  if (options.step !== undefined) {
    const { content, headingEnd } = regionOf(source, findStep(before, options.step));
    const references = (doc: SkillDocument) => doc.steps.find((step) => step.id === options.step)?.references ?? [];
    if (references(before.doc).some((reference) => reference.path === path)) {
      throw new EditError('This step already refers to the same file.');
    }
    return attempt(
      source,
      (escape) => insertBlock(source, content?.end ?? headingEnd, WORDING[/^scripts\//.test(path) ? 'run' : 'read'] + link(path, url, escape)),
      ({ doc }) =>
        preserves(before.doc, doc) &&
        references(doc).some((reference) => reference.path === path && reference.label === path),
    );
  }

  const section = before.sections.find((candidate) => candidate.reserved === 'references');
  const items = (doc: SkillDocument) =>
    doc.reserved.filter((reserved) => reserved.name === 'references').flatMap((reserved) => reserved.items.map((item) => item.text));
  if (section?.references.some((reference) => reference.path === path)) {
    throw new EditError('References already contains the same file.');
  }
  return attempt(
    source,
    (escape) => {
      const item = link(path, url, escape);
      return section ? appendItem(source, section, item) : insertSection(source, before, 'references', `- ${item}`);
    },
    ({ doc }) => preserves(before.doc, doc) && same(items(doc), [...items(before.doc), path]),
  );
}

// ---- 検証 ----

/**
 * 編集後の文章を解析し直し、意図した結果になる場合だけ採用する。
 * 入力はまずそのまま書き、Markdownの記号として解釈された場合は打ち消して書き直す。
 */
function attempt(
  source: string,
  build: (escape: Escape) => string,
  accept: (after: Analysis, result: string) => boolean,
  reason = BROKEN_STRUCTURE,
): TextEdit {
  for (const escape of [(text: string) => text, escapeMarkdown]) {
    const result = build(escape);
    if (accept(analyzeSkill(result), result)) return difference(source, result);
  }
  throw new EditError(reason);
}

/** 加える編集で、既存のステップと進み先がすべて残っているか。 */
function preserves(before: SkillDocument, after: SkillDocument): boolean {
  const ids = new Set(after.steps.map((step) => step.id));
  return (
    after.title === before.title &&
    before.steps.every((step) => ids.has(step.id)) &&
    before.edges.every((edge) => hasEdge(after, edge.from, edge.to, edge.label)) &&
    after.brokenLinks.length <= before.brokenLinks.length
  );
}

/** ステップの並びと、exceptを除くステップの行き先が変わっていないか。 */
function sameFlow(before: SkillDocument, after: SkillDocument, except?: string): boolean {
  const steps = (doc: SkillDocument) => doc.steps.map((step) => `${step.id}\n${step.title}`);
  const edges = (doc: SkillDocument) =>
    doc.edges.filter((edge) => edge.from !== except).map((edge) => JSON.stringify(edge));
  return same(steps(before), steps(after)) && same(edges(before), edges(after));
}

function reasonFor(content: string): string {
  const { titleNode, sections } = analyzeSkill(content);
  if (titleNode || sections.length) return 'Headings with "#" and "##" cannot be used in the content. Use "###" or deeper.';
  const probe = `## x\n\n${content}\n`;
  const { connectors, asks } = regionOf(probe, analyzeSkill(probe).sections[0]!);
  if (connectors.length) return 'Add "condition → [step](#…)" items under "Next steps" instead.';
  if (asks) return 'Write what to ask under "Ask the user" instead.';
  return BROKEN_STRUCTURE;
}

function checkStepTitle(name: string, anchors: Set<string>): void {
  if (!name) throw new EditError('Enter a name.');
  if (/[\r\n]/.test(name)) throw new EditError('Enter the name on a single line.');
  if (RESERVED_HEADINGS.some((reserved) => reserved === name.toLowerCase())) {
    throw new EditError('"{0}" is a reserved heading and cannot be used as a step name.', name);
  }
  const anchor = slug(name);
  if (!anchor) throw new EditError('The name must contain a letter or a number.');
  if (anchor === END_ID) throw new EditError('"{0}" represents the end of the flow and cannot be used as a step name.', name);
  if (anchors.has(anchor)) throw new EditError('A heading with the same name already exists.');
}

function findStep({ sections }: Analysis, id: string): Section {
  const section = sections.find((candidate) => candidate.stepId === id);
  if (!section) throw new EditError(STEP_NOT_FOUND);
  return section;
}

function titleOf({ doc }: Analysis, id: string): string {
  return id === END_ID ? WORDING.end : (doc.steps.find((step) => step.id === id)?.title ?? id);
}

function findConnector(source: string, analysis: Analysis, from: string, index: number) {
  const connector = regionOf(source, findStep(analysis, from)).connectors[index];
  if (!connector) throw new EditError('The next step was not found. Wait for the view to update, then try again.');
  return connector;
}

function connectorKeys(source: string, analysis: Analysis, id: string): string[] {
  return regionOf(source, findStep(analysis, id)).connectors.map((connector) => {
    const to = decode(connector.link.url.slice(1));
    return connectorKey(conditionOf(connector, to, titleOf(analysis, to)), to);
  });
}

function askLines(source: string, analysis: Analysis, id: string): string[] {
  return regionOf(source, findStep(analysis, id)).asks?.lines ?? [];
}

function connectorKey(label: string, to: string): string {
  return `${to}\n${label}`;
}

function hasEdge(doc: SkillDocument, from: string, to: string, label: string): boolean {
  return doc.edges.some((edge) => edge.from === from && edge.to === to && edge.label === label);
}

// ---- 文字列の組み立て ----

function insertFirstStep(source: string, { sections }: Analysis, heading: string): string {
  const first = sections.find((section) => section.stepId !== undefined);
  if (first) return insertBefore(source, first.heading.position!.start.offset!, heading);
  const overview = sections.find((section) => section.reserved === 'overview');
  if (overview) return insertBlock(source, endOf(overview), heading);
  if (sections[0]) return insertBefore(source, sections[0].heading.position!.start.offset!, heading);
  return insertBlock(source, source.trimEnd().length, heading);
}

/** 進み先のリストに続けるか、新しいリストを作る。どちらでも、前に「Next:」の行がなければ置く。 */
function appendConnector(source: string, before: Analysis, section: Section, item: string): string {
  const [first] = regionOf(source, section).connectors;
  const last = section.body.at(-1);
  if (first) {
    const added = appendItem(source, section, item);
    const previous = section.body.at(-2);
    if (previous && isLead(previous)) return added;
    const newline = eol(source);
    const start = lineStart(source, first.item.position!.start.offset!);
    const gap = /\n[ \t]*\r?\n$/.test(source.slice(0, start)) ? '' : newline;
    return splice(added, start, gap + leadOf(before) + newline.repeat(2));
  }
  const lead = last && isLead(last) ? [] : [leadOf(before), ''];
  return insertBlock(source, endOf(section), [...lead, `- ${item}`].join(eol(source)));
}

/** 本文がリストで終わっていれば同じ書き方で項目を続け、そうでなければ新しいリストを作る。 */
function appendItem(source: string, section: Section, content: string): string {
  const last = section.body.at(-1);
  if (!last || !isBulletList(last)) return insertBlock(source, endOf(section), `- ${content}`);
  const item = last.children.at(-1)!.position!;
  const start = item.start.offset!;
  const indent = source.slice(lineStart(source, start), start);
  return splice(source, item.end.offset!, `${eol(source)}${indent}${source[start]} ${content}`);
}

/**
 * idのステップへのリンクを、toへ張り替える編集。
 * 文言が行き先の名前だったリンク（条件なし）は文言もlabelに変え、条件は変えない。
 */
function retarget(
  source: string,
  { root, doc }: Analysis,
  id: string,
  to: string,
  label: string,
  oldTitle = doc.steps.find((step) => step.id === id)?.title,
): TextEdit[] {
  const edits: TextEdit[] = [];
  walk(root, (node) => {
    if ((node.type !== 'link' && node.type !== 'definition') || !node.url.startsWith('#')) return;
    if (decode(node.url.slice(1)) !== id) return;
    const end = node.position!.end.offset!;
    const start = source.lastIndexOf(node.url, end);
    if (start < node.position!.start.offset!) throw new EditError(BROKEN_STRUCTURE);
    edits.push({ start, end: start + node.url.length, text: `#${to}` });
    const first = node.type === 'link' ? node.children[0] : undefined;
    if (node.type === 'link' && first && inlineText(node) === oldTitle) {
      edits.push({
        start: first.position!.start.offset!,
        end: node.children.at(-1)!.position!.end.offset!,
        text: label,
      });
    }
  });
  return edits;
}

function replaceRanges(source: string, edits: TextEdit[]): string {
  return edits.toSorted((a, b) => b.start - a.start).reduce(applyTextEdit, source);
}

/** 行の単位で取り除き、続く空行も詰める。 */
function removeRange(source: string, start: number, end: number): string {
  const before = source.slice(0, lineStart(source, start));
  const after = source.slice(end);
  if (after.trim()) return before + after.replace(/^\s*\n/, '');
  return before.trim() ? before.trimEnd() + eol(source) : '';
}

/** 前後に空行を置いて、offsetの位置にまとまりを加える。 */
function insertBlock(source: string, offset: number, block: string): string {
  const newline = eol(source);
  const rest = source.slice(offset);
  const before = source.slice(0, offset).trim() ? newline + newline : '';
  const separated = !rest.trim() || /^[ \t]*\r?\n[ \t]*\r?\n/.test(rest);
  return splice(source, offset, before + block + (rest === '' || !separated ? newline : ''));
}

function insertBefore(source: string, offset: number, block: string): string {
  return splice(source, lineStart(source, offset), block + eol(source).repeat(2));
}

function splice(source: string, offset: number, text: string): string {
  return source.slice(0, offset) + text + source.slice(offset);
}

/** 変わった範囲だけの編集にして、カーソル位置や元に戻す履歴への影響を抑える。 */
function difference(before: string, after: string): TextEdit {
  const limit = Math.min(before.length, after.length);
  let start = 0;
  while (start < limit && before[start] === after[start]) start++;
  let tail = 0;
  while (tail < limit - start && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++;
  const end = before.length - tail;
  let text = after.slice(start, after.length - tail);
  // 前後に同じ文字が並ぶと、差分が次の見出しの「## 」まで食い込む。加えた行の末尾で終わるよう前にずらす。
  if (start === end) {
    while (start > 0 && text && text.at(-1) === before[start - 1]) {
      start--;
      text = text.at(-1) + text.slice(0, -1);
    }
    return { start, end: start, text };
  }
  return { start, end, text };
}

function endOf({ heading, body }: Section): number {
  return (body.at(-1) ?? heading).position!.end.offset!;
}

function link(label: string, url: string, escape: Escape): string {
  return `[${escape(label)}](${url})`;
}

function singleLine(value: string): string {
  return value.trim().replace(/\s*\n\s*/g, ' ');
}

function escapeMarkdown(text: string): string {
  return text.replace(/[\\`*_[\]<>&#~!]|^[-+]|(?<=^\d+)[.)]/g, '\\$&');
}

/** 日本語は読めるまま残し、リンク先として書けない文字だけを変換する。 */
function encodePath(path: string): string {
  return path.replace(/[\s%#?()<>\\]/g, (char) =>
    [...new TextEncoder().encode(char)].map((byte) => `%${byte.toString(16).toUpperCase().padStart(2, '0')}`).join(''),
  );
}

function slug(text: string): string {
  return new GithubSlugger().slug(text);
}

function eol(source: string): string {
  return source.includes('\r\n') ? '\r\n' : '\n';
}

function same(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}
