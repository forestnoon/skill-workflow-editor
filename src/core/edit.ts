import GithubSlugger from 'github-slugger';
import { isScalar, parseDocument, stringify, type YAMLMap } from 'yaml';
import { END_ID, RESERVED_HEADINGS, type ReservedName, type SkillDocument } from './model';
import { analyzeSkill, decode, inlineText, walk, type Analysis, type Section } from './parse';
import { contentOf, isBulletList, lineStart, normalize, regionOf, wholeContentOf } from './region';

/** 元の文章のstartからendまでをtextに置き換える編集。 */
export interface TextEdit {
  start: number;
  end: number;
  text: string;
}

/** 利用者にそのまま見せられる、編集できない理由。 */
export class EditError extends Error {}

/** 分岐を加えたときに、もともと自動でつながっていた先へ付ける条件。 */
const OTHERWISE = 'それ以外';
const BROKEN_STRUCTURE = 'Markdownの構造が崩れるため、反映していません。閉じていないコードブロックなどがないか確認してください。';
const STEP_NOT_FOUND = '対象のステップが見つかりません。表示が更新されてから、もう一度お試しください。';

type Escape = (text: string) => string;

export function applyTextEdit(source: string, { start, end, text }: TextEdit): string {
  return source.slice(0, start) + text + source.slice(end);
}

// ---- 基本情報 ----

/** 該当する値だけを書き換え、ほかの項目やコメントには触れない。 */
export function setFrontmatter(source: string, key: 'name' | 'description', value: string): TextEdit {
  const { doc, root } = analyzeSkill(source);
  const scalar = stringify(value.trim().replace(/\s*\n\s*/g, ' '), { lineWidth: 0 }).trimEnd();
  const newline = eol(source);
  const node = root.children[0];

  if (node?.type !== 'yaml') {
    const block = ['---', `${key}: ${scalar}`, '---'].join(newline);
    return difference(source, block + newline + (source.trim() ? newline + source : ''));
  }
  if (doc.frontmatter?.error) throw new EditError('frontmatterを読み取れないため、反映していません。Markdownを直接直してください。');

  const start = source.indexOf('\n', node.position!.start.offset) + 1;
  const end = lineStart(source, node.position!.end.offset!);
  const { contents } = parseDocument(source.slice(start, end));
  const pair = (contents as YAMLMap | null)?.items?.find((item) => isScalar(item.key) && item.key.value === key);
  const range = (pair?.value as { range?: [number, number, number] } | null)?.range;
  if (range) {
    const raw = source.slice(start + range[0], start + range[1]);
    const prefix = /\s/.test(source[start + range[0] - 1]!) ? '' : ' ';
    return difference(
      source,
      source.slice(0, start + range[0]) + prefix + scalar + source.slice(start + range[0] + raw.trimEnd().length),
    );
  }
  const offset = key === 'name' ? start : end;
  return difference(source, splice(source, offset, `${key}: ${scalar}${newline}`));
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
    '同じ名前の見出しがあるか、タイトルとして使えない文字が含まれています。',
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
  const base = '新しいステップ';
  let title = base;
  for (let count = 2; anchors.has(slug(title)); count++) title = `${base}${count}`;
  return title;
}

/**
 * ステップを加える。afterを省くと先頭に置く。
 * conditionを渡すと、afterのステップから新しいステップへ進む分岐も加える。
 */
export function addStep(source: string, options: { after?: string; title: string; condition?: string }): TextEdit {
  const title = options.title.trim();
  const before = analyzeSkill(source);
  checkStepTitle(title, before.anchors);
  const after = options.after === undefined ? undefined : findStep(before, options.after);
  const condition = after && options.condition?.trim();

  const index = after ? before.doc.steps.findIndex((step) => step.id === after.stepId) + 1 : 0;
  const ids = before.doc.steps.map((step) => step.id);
  ids.splice(index, 0, slug(title));

  return attempt(
    source,
    (escape) => {
      const heading = `## ${escape(title)}`;
      if (!after) return insertFirstStep(source, before, heading);
      if (!condition) return insertBlock(source, endOf(after), heading);
      const linked = appendLinks(source, after, [link(condition, `#${slug(title)}`, escape)]);
      return insertBlock(linked, endOf(findStep(analyzeSkill(linked), after.stepId!)), heading);
    },
    ({ doc }) =>
      preserves(before.doc, doc) &&
      same(doc.steps.map((step) => step.id), ids) &&
      doc.steps[index]!.title === title &&
      (!condition || hasEdge(doc, after!.stepId!, slug(title), condition)),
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
        ...retarget(source, before, id, slug(title)),
      ]);
    },
    ({ doc }) =>
      same(doc.steps.map((step) => step.title), titles) &&
      doc.steps.some((step) => step.id === slug(title)) &&
      doc.brokenLinks.length <= before.doc.brokenLinks.length,
  );
}

/** 末尾の分岐のリストを除いた、ステップの内容を書き換える。 */
export function setStepContent(source: string, id: string, value: string): TextEdit {
  const content = normalize(value);
  const before = analyzeSkill(source);
  const { headingEnd, content: range } = regionOf(source, findStep(before, id));
  const text = content.replace(/\n/g, eol(source));

  return attempt(
    source,
    () => {
      if (!range) return content ? insertBlock(source, headingEnd, text) : source;
      if (!content) return source.slice(0, headingEnd) + source.slice(range.end);
      const rest = source.slice(range.end);
      // 箇条書きの途中で内容と分岐が分かれている場合も、分岐が内容に取り込まれないようにする。
      const gap = /^[ \t]*\r?\n[ \t]*\S/.test(rest) ? eol(source) : '';
      return source.slice(0, range.start) + text + gap + rest;
    },
    (after, result) =>
      after.sections.length === before.sections.length &&
      sameFlow(before.doc, after.doc, id) &&
      contentOf(result, findStep(after, id)) === content &&
      same(connectorKeys(result, after, id), connectorKeys(source, before, id)),
    reasonFor(content),
  );
}

/** 進む先が1つに決まるステップなら、そのステップへのリンクを次の行き先へつなぎ替えて取り除く。 */
export function removeStep(source: string, id: string): TextEdit {
  const before = analyzeSkill(source);
  const section = findStep(before, id);
  const next = onlySuccessor(before.doc, id);
  const removed = removeRange(source, section.heading.position!.start.offset!, endOf(section));
  const after = analyzeSkill(removed);
  const result =
    next && !after.anchors.has(id) ? replaceRanges(removed, retarget(removed, after, id, next)) : removed;

  const titles = before.sections.filter((other) => other !== section).map((other) => inlineText(other.heading));
  if (!same(analyzeSkill(result).sections.map((other) => inlineText(other.heading)), titles)) {
    throw new EditError(BROKEN_STRUCTURE);
  }
  return difference(source, result);
}

/** 取り除いたときに、行き先を選び直す必要があるリンクの数。 */
export function countOrphanedLinks(source: string, id: string): number {
  const { doc } = analyzeSkill(source);
  if (onlySuccessor(doc, id)) return 0;
  return doc.edges.filter((edge) => edge.to === id && edge.from !== id && !edge.auto).length;
}

function onlySuccessor(doc: SkillDocument, id: string): string | undefined {
  const targets = new Set(doc.edges.filter((edge) => edge.from === id && edge.to !== id).map((edge) => edge.to));
  return targets.size === 1 ? [...targets][0] : undefined;
}

// ---- 分岐 ----

/** 分岐を加える。自動でつながっていた先があれば、それも「それ以外」のリンクとして残す。 */
export function addBranch(source: string, options: { from: string; to: string; label: string }): TextEdit {
  const { from, to } = options;
  const label = checkLabel(options.label);
  const before = analyzeSkill(source);
  const section = findStep(before, from);
  if (to !== END_ID) findStep(before, to);
  if (hasEdge(before.doc, from, to, label)) throw new EditError('同じ分岐がすでにあります。');

  const auto = before.doc.edges.find((edge) => edge.from === from && edge.auto);
  const kept = auto && auto.to !== to ? auto : undefined;
  return attempt(
    source,
    (escape) =>
      appendLinks(source, section, [
        link(label, `#${to}`, escape),
        ...(kept ? [link(OTHERWISE, `#${kept.to}`, escape)] : []),
      ]),
    ({ doc }) =>
      preserves(before.doc, doc) && hasEdge(doc, from, to, label) && (!kept || hasEdge(doc, from, kept.to, OTHERWISE)),
  );
}

export function updateConnector(
  source: string,
  options: { from: string; index: number; to: string; label: string },
): TextEdit {
  const { from, index, to } = options;
  const label = checkLabel(options.label);
  const before = analyzeSkill(source);
  const connector = findConnector(source, before, from, index);
  const expected = connectorKeys(source, before, from).with(index, connectorKey(label, to));
  // 条件を変えていなければ、太字などの書式を残す。
  const { children, position } = connector.link;
  const raw = source.slice(children[0]?.position!.start.offset, children.at(-1)?.position!.end.offset);
  const unchanged = inlineText(connector.link) === label;

  return attempt(
    source,
    (escape) =>
      source.slice(0, position!.start.offset) +
      (unchanged ? `[${raw}](#${to})` : link(label, `#${to}`, escape)) +
      source.slice(position!.end.offset),
    (after, result) => sameFlow(before.doc, after.doc, from) && same(connectorKeys(result, after, from), expected),
  );
}

export function removeConnector(source: string, options: { from: string; index: number }): TextEdit {
  const { from, index } = options;
  const before = analyzeSkill(source);
  const { item } = findConnector(source, before, from, index);
  const { connectors, content, headingEnd } = regionOf(source, findStep(before, from));
  const next = connectors[index + 1]?.item;

  return attempt(
    source,
    () =>
      index === 0 && next
        ? source.slice(0, lineStart(source, item.position!.start.offset!)) +
          source.slice(lineStart(source, next.position!.start.offset!))
        : source.slice(0, connectors[index - 1]?.item.position!.end.offset ?? content?.end ?? headingEnd) +
          source.slice(item.position!.end.offset),
    (after, result) =>
      sameFlow(before.doc, after.doc, from) &&
      same(connectorKeys(result, after, from), connectorKeys(source, before, from).toSpliced(index, 1)),
  );
}

// ---- 参照資料 ----

/** 参照資料を加える。stepを省くとReferencesに書き、見出しがなければ末尾に作る。 */
export function addReference(source: string, options: { step?: string; path: string; label: string }): TextEdit {
  const { path } = options;
  const label = options.label.trim();
  if (!label) throw new EditError('資料の名前を入力してください。');

  const before = analyzeSkill(source);
  const url = encodePath(path);

  if (options.step !== undefined) {
    const { content, headingEnd } = regionOf(source, findStep(before, options.step));
    const references = (doc: SkillDocument) => doc.steps.find((step) => step.id === options.step)?.references ?? [];
    if (references(before.doc).some((reference) => reference.path === path)) {
      throw new EditError('このステップは、同じ資料をすでに参照しています。');
    }
    return attempt(
      source,
      (escape) => insertBlock(source, content?.end ?? headingEnd, `参照：${link(label, url, escape)}`),
      ({ doc }) =>
        preserves(before.doc, doc) &&
        references(doc).some((reference) => reference.path === path && reference.label === label),
    );
  }

  const section = before.sections.find((candidate) => candidate.reserved === 'references');
  const items = (doc: SkillDocument) =>
    doc.reserved.filter((reserved) => reserved.name === 'references').flatMap((reserved) => reserved.items);
  if (section && wholeContentOf(source, section).includes(`](${url})`)) {
    throw new EditError('Referencesに、同じ資料がすでにあります。');
  }
  return attempt(
    source,
    (escape) => {
      const item = link(label, url, escape);
      return section ? appendLinks(source, section, [item]) : insertSection(source, before, 'references', `- ${item}`);
    },
    ({ doc }) => preserves(before.doc, doc) && same(items(doc), [...items(before.doc), label]),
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

/** 加える編集で、既存のステップと分岐がすべて残っているか。 */
function preserves(before: SkillDocument, after: SkillDocument): boolean {
  const ids = new Set(after.steps.map((step) => step.id));
  return (
    after.title === before.title &&
    before.steps.every((step) => ids.has(step.id)) &&
    before.edges.every((edge) => edge.auto || hasEdge(after, edge.from, edge.to, edge.label)) &&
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
  if (titleNode || sections.length) return '「#」と「##」の見出しは、内容の中では使えません。「###」以下を使ってください。';
  const probe = `## x\n\n${content}\n`;
  if (regionOf(probe, analyzeSkill(probe).sections[0]!).connectors.length) {
    return 'ページ内リンクだけの項目は、「次の進み先」に追加してください。';
  }
  return BROKEN_STRUCTURE;
}

function checkStepTitle(name: string, anchors: Set<string>): void {
  if (!name) throw new EditError('名前を入力してください。');
  if (/[\r\n]/.test(name)) throw new EditError('名前は1行で入力してください。');
  if (RESERVED_HEADINGS.some((reserved) => reserved === name.toLowerCase())) {
    throw new EditError(`「${name}」は予約見出しのため、ステップの名前に使えません。`);
  }
  const anchor = slug(name);
  if (!anchor) throw new EditError('文字か数字を含む名前にしてください。');
  if (anchor === END_ID) throw new EditError(`「${name}」は終了を表すため、ステップの名前に使えません。`);
  if (anchors.has(anchor)) throw new EditError('同じ名前の見出しがすでにあります。');
}

function checkLabel(value: string): string {
  const label = singleLine(value);
  if (!label) throw new EditError('条件を入力してください。');
  return label;
}

function findStep({ sections }: Analysis, id: string): Section {
  const section = sections.find((candidate) => candidate.stepId === id);
  if (!section) throw new EditError(STEP_NOT_FOUND);
  return section;
}

function findConnector(source: string, analysis: Analysis, from: string, index: number) {
  const connector = regionOf(source, findStep(analysis, from)).connectors[index];
  if (!connector) throw new EditError('対象の分岐が見つかりません。表示が更新されてから、もう一度お試しください。');
  return connector;
}

function connectorKeys(source: string, analysis: Analysis, id: string): string[] {
  return regionOf(source, findStep(analysis, id)).connectors.map(({ link: { url }, link: node }) =>
    connectorKey(inlineText(node), decode(url.slice(1))),
  );
}

function connectorKey(label: string, to: string): string {
  return `${to}\n${label}`;
}

function hasEdge(doc: SkillDocument, from: string, to: string, label: string): boolean {
  return doc.edges.some((edge) => !edge.auto && edge.from === from && edge.to === to && edge.label === label);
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

/** 本文がリストで終わっていれば同じ書き方で項目を続け、そうでなければ新しいリストを作る。 */
function appendLinks(source: string, section: Section, links: string[]): string {
  const last = section.body.at(-1);
  if (!last || !isBulletList(last)) {
    return insertBlock(source, endOf(section), links.map((item) => `- ${item}`).join(eol(source)));
  }
  const item = last.children.at(-1)!.position!;
  const start = item.start.offset!;
  const indent = source.slice(lineStart(source, start), start);
  const text = links.map((content) => `${eol(source)}${indent}${source[start]} ${content}`).join('');
  return splice(source, item.end.offset!, text);
}

/** idのステップへのリンクを、toへ張り替える編集。リンクの文言や書き方は変えない。 */
function retarget(source: string, { root }: Analysis, id: string, to: string): TextEdit[] {
  const edits: TextEdit[] = [];
  walk(root, (node) => {
    if ((node.type !== 'link' && node.type !== 'definition') || !node.url.startsWith('#')) return;
    if (decode(node.url.slice(1)) !== id) return;
    const end = node.position!.end.offset!;
    const start = source.lastIndexOf(node.url, end);
    if (start < node.position!.start.offset!) throw new EditError(BROKEN_STRUCTURE);
    edits.push({ start, end: start + node.url.length, text: `#${to}` });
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
  return text.replace(/[\\`*_[\]<>&#~!]/g, '\\$&');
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
