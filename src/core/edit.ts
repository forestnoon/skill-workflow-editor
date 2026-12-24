import GithubSlugger from 'github-slugger';
import type { List, RootContent } from 'mdast';
import { toString } from 'mdast-util-to-string';
import { END_ID, RESERVED_HEADINGS, type SkillDocument } from './model';
import { analyzeSkill, type Analysis, type Section } from './parse';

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

type Escape = (text: string) => string;

export function validateStepTitle(source: string, title: string): string | undefined {
  const name = title.trim();
  if (!name) return '名前を入力してください。';
  if (/[\r\n]/.test(name)) return '名前は1行で入力してください。';
  if (RESERVED_HEADINGS.some((reserved) => reserved === name.toLowerCase())) {
    return `「${name}」は予約見出しのため、ステップの名前に使えません。`;
  }
  const anchor = slug(name);
  if (!anchor) return '文字か数字を含む名前にしてください。';
  if (anchor === END_ID) return `「${name}」は終了を表すため、ステップの名前に使えません。`;
  if (analyzeSkill(source).anchors.has(anchor)) return '同じ名前の見出しがすでにあります。';
  return undefined;
}

/**
 * ステップを加える。afterを省くと先頭に置く。
 * afterのステップがリンクで行き先を決めている場合は、conditionを条件とするリンクも加える。
 */
export function addStep(source: string, options: { after?: string; title: string; condition?: string }): TextEdit {
  const title = options.title.trim();
  const invalid = validateStepTitle(source, title);
  if (invalid) throw new EditError(invalid);

  const before = analyzeSkill(source);
  const after = options.after === undefined ? undefined : findStep(before, options.after);
  const condition = options.condition?.trim();
  if (after && !hasAutoEdge(before.doc, after.stepId!) && !condition) {
    throw new EditError('新しいステップへ進む条件を入力してください。');
  }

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
    (doc) =>
      same(doc.steps.map((step) => step.id), ids) &&
      doc.steps[index]!.title === title &&
      (!condition || hasEdge(doc, after!.stepId!, slug(title), condition)),
  );
}

/** 分岐を加える。自動でつながっていた先があれば、それも「それ以外」のリンクとして残す。 */
export function addBranch(source: string, options: { from: string; to: string; label: string }): TextEdit {
  const { from, to } = options;
  const label = options.label.trim();
  if (!label) throw new EditError('条件を入力してください。');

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
    (doc) => hasEdge(doc, from, to, label) && (!kept || hasEdge(doc, from, kept.to, OTHERWISE)),
  );
}

/** 参照資料を加える。stepを省くとReferencesに書き、見出しがなければ末尾に作る。 */
export function addReference(source: string, options: { step?: string; path: string; label: string }): TextEdit {
  const { path } = options;
  const label = options.label.trim();
  if (!label) throw new EditError('資料の名前を入力してください。');

  const before = analyzeSkill(source);
  const url = encodePath(path);

  if (options.step !== undefined) {
    const section = findStep(before, options.step);
    const references = (doc: SkillDocument) => doc.steps.find((step) => step.id === options.step)?.references ?? [];
    if (references(before.doc).some((reference) => reference.path === path)) {
      throw new EditError('このステップは、同じ資料をすでに参照しています。');
    }
    return attempt(
      source,
      (escape) => {
        const line = `参照：${link(label, url, escape)}`;
        const connectors = findConnectorList(section);
        return connectors
          ? insertBefore(source, connectors.position!.start.offset!, line)
          : insertBlock(source, endOf(section), line);
      },
      (doc) => references(doc).some((reference) => reference.path === path && reference.label === label),
    );
  }

  const section = before.sections.find((candidate) => candidate.reserved === 'references');
  const items = (doc: SkillDocument) =>
    doc.reserved.filter((reserved) => reserved.name === 'references').flatMap((reserved) => reserved.items);
  if (section && source.slice(section.heading.position!.end.offset, endOf(section)).includes(`](${url})`)) {
    throw new EditError('Referencesに、同じ資料がすでにあります。');
  }
  return attempt(
    source,
    (escape) => {
      const item = link(label, url, escape);
      return section
        ? appendLinks(source, section, [item])
        : insertBlock(source, source.trimEnd().length, `## References${eol(source)}${eol(source)}- ${item}`);
    },
    (doc) => same(items(doc), [...items(before.doc), label]),
  );
}

/**
 * 編集後の文章を解析し直し、既存の内容を保ったまま意図した結果になる場合だけ採用する。
 * 入力はまずそのまま書き、Markdownの記号として解釈された場合は打ち消して書き直す。
 */
function attempt(source: string, build: (escape: Escape) => string, accept: (doc: SkillDocument) => boolean): TextEdit {
  const before = analyzeSkill(source).doc;
  for (const escape of [(text: string) => text, escapeMarkdown]) {
    const result = build(escape);
    const { doc } = analyzeSkill(result);
    if (accept(doc) && preserves(before, doc)) return difference(source, result);
  }
  throw new EditError('Markdownの構造が崩れるため、追加できませんでした。閉じていないコードブロックなどがないか確認してください。');
}

function preserves(before: SkillDocument, after: SkillDocument): boolean {
  const ids = new Set(after.steps.map((step) => step.id));
  return (
    after.title === before.title &&
    before.steps.every((step) => ids.has(step.id)) &&
    before.edges.every((edge) => edge.auto || hasEdge(after, edge.from, edge.to, edge.label)) &&
    after.brokenLinks.length <= before.brokenLinks.length
  );
}

function insertFirstStep(source: string, { sections }: Analysis, heading: string): string {
  const first = sections.find((section) => section.stepId !== undefined);
  if (first) return insertBefore(source, first.heading.position!.start.offset!, heading);
  const overview = sections.find((section) => section.reserved === 'overview');
  if (overview) return insertBlock(source, endOf(overview), heading);
  if (sections[0]) return insertBefore(source, sections[0].heading.position!.start.offset!, heading);
  return insertBlock(source, source.trimEnd().length, heading);
}

/** 分岐のリスト、または末尾のリストに項目を加える。どちらもなければ新しいリストを作る。 */
function appendLinks(source: string, section: Section, links: string[]): string {
  const last = section.body.at(-1);
  const list = findConnectorList(section) ?? (last && isBulletList(last) ? last : undefined);
  if (!list) return insertBlock(source, endOf(section), links.map((item) => `- ${item}`).join(eol(source)));

  const item = list.children.at(-1)!.position!;
  const start = item.start.offset!;
  const indent = source.slice(lineStart(source, start), start);
  const text = links.map((content) => `${eol(source)}${indent}${source[start]} ${content}`).join('');
  return splice(source, item.end.offset!, text);
}

/** 項目がページ内リンクだけでできたリストを、分岐のリストとみなす。 */
function findConnectorList({ body }: Section): List | undefined {
  return body.filter(isBulletList).findLast((list) =>
    list.children.some((item) => {
      const [paragraph] = item.children;
      if (paragraph?.type !== 'paragraph') return false;
      const [only, ...rest] = paragraph.children.filter((child) => child.type !== 'text' || toString(child).trim());
      return only?.type === 'link' && only.url.startsWith('#') && !rest.length;
    }),
  );
}

function isBulletList(node: RootContent): node is List {
  return node.type === 'list' && !node.ordered;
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
    while (start > 0 && text.at(-1) === before[start - 1]) {
      start--;
      text = text.at(-1) + text.slice(0, -1);
    }
    return { start, end: start, text };
  }
  return { start, end, text };
}

function findStep({ sections }: Analysis, id: string): Section {
  const section = sections.find((candidate) => candidate.stepId === id);
  if (!section) throw new EditError('対象のステップが見つかりません。図が更新されてから、もう一度お試しください。');
  return section;
}

function hasAutoEdge(doc: SkillDocument, id: string): boolean {
  return doc.edges.some((edge) => edge.from === id && edge.auto);
}

function hasEdge(doc: SkillDocument, from: string, to: string, label: string): boolean {
  return doc.edges.some((edge) => !edge.auto && edge.from === from && edge.to === to && edge.label === label);
}

function endOf({ heading, body }: Section): number {
  return (body.at(-1) ?? heading).position!.end.offset!;
}

function lineStart(source: string, offset: number): number {
  return source.lastIndexOf('\n', offset - 1) + 1;
}

function link(label: string, url: string, escape: Escape): string {
  return `[${escape(label)}](${url})`;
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
