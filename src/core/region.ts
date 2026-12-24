import type { Link, List, ListItem, RootContent } from 'mdast';
import { toString } from 'mdast-util-to-string';
import { WORDING } from './language';
import { conditionBefore, inlineText, walk, type Analysis, type Section } from './parse';

export interface Connector {
  item: ListItem;
  link: Link;
  label: string;
  /** 「条件 → [行き先](#…)」の条件。矢印がなければundefined。 */
  condition?: string;
  /** 条件の書式を残すための、書かれているままの条件の範囲。 */
  conditionRange: { start: number; end: number };
}

/** 進み先のリストの前に置く1行。すでに書かれていれば、その表記に合わせる。 */
export function leadOf({ root }: Analysis): string {
  const written = root.children.find((node) => node.type !== 'yaml' && isLead(node));
  return written ? toString(written).trim() : WORDING.lead;
}

/** H2の本文を、自由に書ける「内容」と、末尾に並ぶ「進み先」に分けたもの。位置は文字数で表す。 */
export interface Region {
  headingEnd: number;
  /** 内容の範囲。内容がなければundefined。 */
  content: { start: number; end: number } | undefined;
  /** 進み先のリストの前に、「Next:」の1行があるか。 */
  lead: boolean;
  connectors: Connector[];
  /** 内容と進み先の間にあり、1行ずつ書き換えられる、ユーザーに確認すること。 */
  asks: { listStart: number; end: number; lines: string[] } | undefined;
}

/** 「Ask the user:」の行と、その下に並ぶ項目。 */
export interface AskList {
  lead: RootContent;
  list: List;
  items: ListItem[];
}

/**
 * 本文の最後のリストのうち、「条件 → [行き先](#…)」かページ内リンクだけの項目が、
 * 末尾に続いている部分を「進み先」とみなす。その直前の「Ask the user:」のリストも、内容とは分ける。
 */
export function regionOf(source: string, { heading, body }: Section): Region {
  const last = body.at(-1);
  const items = last && isBulletList(last) ? last.children : [];
  const connectors: Connector[] = [];
  for (const item of items.toReversed()) {
    const connector = connectorOf(source, item);
    if (!connector) break;
    connectors.unshift(connector);
  }

  const plain = items[items.length - connectors.length - 1];
  const previous = body.at(-2);
  const lead = Boolean(connectors.length && !plain && previous && isLead(previous));
  const mixed = connectors.length ? plain : undefined;
  const rest = connectors.length && !mixed ? body.slice(0, lead ? -2 : -1) : body;
  const asks = mixed ? undefined : editableAsks(source, rest);
  const lastContent = mixed ?? rest.at(asks ? -3 : -1);
  return {
    headingEnd: heading.position!.end.offset!,
    content: lastContent && {
      start: lineStart(source, body[0]!.position!.start.offset!),
      end: lastContent.position!.end.offset!,
    },
    lead,
    connectors,
    asks,
  };
}

/** 末尾にある「Ask the user:」のリスト。1行で書けない項目があれば、書き換えると失われるため、内容として扱う。 */
function editableAsks(source: string, body: RootContent[]): Region['asks'] {
  const [lead, list] = body.slice(-2);
  if (!lead || !list || !isAskLead(lead) || !isBulletList(list)) return undefined;
  const lines: string[] = [];
  for (const { children } of list.children) {
    const [paragraph, ...others] = children;
    if (!paragraph) continue;
    const line = source.slice(paragraph.position!.start.offset, paragraph.position!.end.offset);
    if (paragraph.type !== 'paragraph' || others.length || line.includes('\n')) return undefined;
    lines.push(line);
  }
  return { listStart: lineStart(source, list.position!.start.offset!), end: list.position!.end.offset!, lines };
}

/** ステップの中のすべての「Ask the user:」。確認することが並んでいない行は、emptyに分ける。 */
export function asksOf(source: string, section: Section): { lists: AskList[]; empty: RootContent[] } {
  const { body } = section;
  const until = regionOf(source, section).connectors[0]?.item.position!.start.offset ?? Infinity;
  const lists: AskList[] = [];
  const empty: RootContent[] = [];
  body.forEach((lead, index) => {
    if (lead.type !== 'paragraph' || !/^ask the user[：:]/i.test(toString(lead).trim())) return;
    const list = body[index + 1];
    // 進み先のリストまで続けて書かれていても、進み先は確認することに含めない。
    const items = isAskLead(lead) && list?.type === 'list' ? list.children.filter((item) => item.children.length && item.position!.start.offset! < until) : [];
    if (items.length) lists.push({ lead, list: list as List, items });
    else empty.push(lead);
  });
  return { lists, empty };
}

/** フォームに表示する内容。改行はLFに揃える。 */
export function contentOf(source: string, section: Section): string {
  const { content } = regionOf(source, section);
  return content ? normalize(source.slice(content.start, content.end)) : '';
}

/** 予約見出しでは、進み先の形をした項目も進み先ではなく内容として扱う。 */
export function wholeContentOf(source: string, { body }: Section): string {
  if (!body.length) return '';
  return normalize(
    source.slice(lineStart(source, body[0]!.position!.start.offset!), body.at(-1)!.position!.end.offset!),
  );
}

export function normalize(text: string): string {
  return text.replace(/\r\n/g, '\n').replace(/^(?:[ \t]*\n)+/, '').trimEnd();
}

export function isBulletList(node: RootContent): node is List {
  return node.type === 'list' && !node.ordered;
}

export function lineStart(source: string, offset: number): number {
  return offset === 0 ? 0 : source.lastIndexOf('\n', offset - 1) + 1;
}

export function isLead(node: RootContent): boolean {
  return node.type === 'paragraph' && /^next(?: steps?)?[：:]$/i.test(toString(node).trim());
}

function isAskLead(node: RootContent): boolean {
  return node.type === 'paragraph' && /^ask the user[：:]$/i.test(toString(node).trim());
}

/** 条件の中にリンクや改行があるものは、フォームで書き換えると失われるため、進み先ではなく内容として扱う。 */
function connectorOf(source: string, item: ListItem): Connector | undefined {
  const [paragraph, ...others] = item.children;
  if (paragraph?.type !== 'paragraph' || others.length) return undefined;
  const link = paragraph.children.findLast((child) => child.type !== 'text' || child.value.trim());
  if (link?.type !== 'link' || !link.url.startsWith('#')) return undefined;

  const start = paragraph.position!.start.offset!;
  const raw = source.slice(start, link.position!.start.offset);
  const before = paragraph.children.slice(0, paragraph.children.indexOf(link));
  const condition = conditionBefore(before.map((child) => toString(child)).join(''));
  let plain = condition !== undefined || !raw.trim();
  for (const child of before) {
    walk(child, ({ type }) => {
      if (type === 'link' || type === 'linkReference' || type === 'image' || type === 'imageReference') plain = false;
    });
  }
  if (!plain || /\n/.test(raw)) return undefined;

  const { children } = link;
  const conditionRange =
    condition === undefined
      ? { start: children[0]?.position!.start.offset ?? start, end: children.at(-1)?.position!.end.offset ?? start }
      : { start, end: start + raw.replace(/\s*(?:→|-+>)\s*$/, '').length };
  return { item, link, label: inlineText(link), condition, conditionRange };
}
