import type { Link, List, ListItem, Root, RootContent } from 'mdast';
import { toString } from 'mdast-util-to-string';
import { END_TITLE } from './model';
import { conditionBefore, inlineText, walk, type Section } from './parse';

export interface Connector {
  item: ListItem;
  link: Link;
  label: string;
  /** 「条件 → [行き先](#…)」の条件。矢印がなければundefined。 */
  condition?: string;
  /** 条件の書式を残すための、書かれているままの条件の範囲。 */
  conditionRange: { start: number; end: number };
}

/** 書き加える文言。本文の言語に合わせる。 */
export interface Wording {
  /** 進み先のリストの前に置く1行。次にどこへ進むかを見つけやすくし、内容の箇条書きとも区切る。 */
  lead: string;
  /** 終了へのリンクの文言。 */
  end: string;
}

export function wordingOf(root: Root): Wording {
  const body = root.children.filter((node) => node.type !== 'yaml');
  const written = body.find(isLead);
  const text = body.map((node) => toString(node)).join('\n');
  const count = (pattern: RegExp) => text.match(pattern)?.length ?? 0;
  // 日本語の文書にも、コマンドやコードの英字は多く含まれる。
  const english = count(/[a-z]/gi) > 0 && count(/[\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Han}]/gu) < count(/[a-z]/gi) * 0.1;
  return {
    lead: written ? toString(written).trim() : english ? 'Next:' : '次の進み先：',
    end: english ? 'End' : END_TITLE,
  };
}

/** H2の本文を、自由に書ける「内容」と、末尾に並ぶ「進み先」に分けたもの。位置は文字数で表す。 */
export interface Region {
  headingEnd: number;
  /** 内容の範囲。内容がなければundefined。 */
  content: { start: number; end: number } | undefined;
  /** 進み先のリストの前に、「次の進み先：」の1行があるか。 */
  lead: boolean;
  connectors: Connector[];
}

/**
 * 本文の最後のリストのうち、「条件 → [行き先](#…)」かページ内リンクだけの項目が、
 * 末尾に続いている部分を「進み先」とみなす。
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
  const lastContent = connectors.length ? (plain ?? body.at(lead ? -3 : -2)) : last;
  return {
    headingEnd: heading.position!.end.offset!,
    content: lastContent && {
      start: lineStart(source, body[0]!.position!.start.offset!),
      end: lastContent.position!.end.offset!,
    },
    lead,
    connectors,
  };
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
  return node.type === 'paragraph' && /^(?:次の進み先|next(?: steps?)?)[：:]$/i.test(toString(node).trim());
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
