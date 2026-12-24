import type { Link, List, ListItem, RootContent } from 'mdast';
import { toString } from 'mdast-util-to-string';
import type { Section } from './parse';

export interface Connector {
  item: ListItem;
  link: Link;
}

/** H2の本文を、自由に書ける「内容」と、末尾に並ぶ「進み先」に分けたもの。位置は文字数で表す。 */
export interface Region {
  headingEnd: number;
  /** 内容の範囲。内容がなければundefined。 */
  content: { start: number; end: number } | undefined;
  connectors: Connector[];
}

/** 本文の最後のリストのうち、ページ内リンクだけの項目が末尾に続いている部分を「進み先」とみなす。 */
export function regionOf(source: string, { heading, body }: Section): Region {
  const last = body.at(-1);
  const items = last && isBulletList(last) ? last.children : [];
  const connectors: Connector[] = [];
  for (const item of items.toReversed()) {
    const link = onlyLink(item);
    if (!link) break;
    connectors.unshift({ item, link });
  }

  const plain = items[items.length - connectors.length - 1];
  const lastContent = connectors.length ? (plain ?? body.at(-2)) : last;
  return {
    headingEnd: heading.position!.end.offset!,
    content: lastContent && {
      start: lineStart(source, body[0]!.position!.start.offset!),
      end: lastContent.position!.end.offset!,
    },
    connectors,
  };
}

/** フォームに表示する内容。改行はLFに揃える。 */
export function contentOf(source: string, section: Section): string {
  const { content } = regionOf(source, section);
  return content ? normalize(source.slice(content.start, content.end)) : '';
}

/** 予約見出しでは、リンクだけの項目も進み先ではなく内容として扱う。 */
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

function onlyLink(item: ListItem): Link | undefined {
  const [paragraph, ...others] = item.children;
  if (paragraph?.type !== 'paragraph' || others.length) return undefined;
  const [only, ...rest] = paragraph.children.filter((child) => child.type !== 'text' || toString(child).trim());
  return only?.type === 'link' && only.url.startsWith('#') && !rest.length ? only : undefined;
}
