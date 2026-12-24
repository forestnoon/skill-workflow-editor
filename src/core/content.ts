import type { ListItem, Nodes, Paragraph, PhrasingContent, RootContent } from 'mdast';
import { toString } from 'mdast-util-to-string';
import type { Block, Detail, Run, StepContent } from './model';
import { isGuide } from './guide';
import { conditionBefore, filePathOf, type Section } from './parse';
import { asksOf, regionOf } from './region';

/** 書かれた改行と区別するための、行を分ける指定の印。 */
const HARD_BREAK = '\u2028';

type Style = Omit<Run, 'text'>;

/**
 * カードに表示する、ステップの中身。
 * 図の線になる進み先、横のカードに並べる確認すること、カードの下や横に並べる資料だけの行は、重ねて表示しないように除く。
 */
export function stepContent(source: string, section: Section, definitions: Map<string, string>): StepContent {
  const end = regionOf(source, section).content?.end ?? 0;
  const { lists } = asksOf(source, section);
  const asked = new Set<RootContent>(lists.flatMap(({ lead, list }) => [lead, list]));
  const nodes = section.body
    .filter((node) => startOf(node) < end && !asked.has(node))
    .map((node) => (node.type === 'list' ? { ...node, children: node.children.filter((item) => startOf(item) < end && !isBranch(item, definitions)) } : node))
    .filter((node) => node.type !== 'paragraph' || isProse(node));

  const content: RootContent[] = [];
  const details: { heading: PhrasingContent[]; nodes: RootContent[] }[] = [];
  for (const node of nodes) {
    if (node.type === 'heading' && node.depth === 3) details.push({ heading: node.children, nodes: [] });
    else (details.at(-1)?.nodes ?? content).push(node);
  }

  const blocks = (children: Nodes[]) => children.flatMap((node) => toBlocks(node, 0, definitions));
  return {
    summary: summarize(content, definitions),
    content: blocks(content),
    details: details.map(({ heading, nodes: children }): Detail => ({ title: toRuns(heading, definitions), blocks: blocks(children) })),
    asks: blocks(lists.map(({ list, items }) => ({ ...list, children: items }))),
  };
}

/** 「条件 → [資料](…)」だけの項目。条件は、資料への線の上に表示する。 */
function isBranch({ children }: ListItem, definitions: Map<string, string>): boolean {
  const [paragraph, ...others] = children;
  if (paragraph?.type !== 'paragraph' || others.length) return false;
  const links = paragraph.children.filter((child) => child.type === 'link' || child.type === 'linkReference');
  const [link] = links;
  if (links.length !== 1 || paragraph.children.at(-1) !== link) return false;
  const path = filePathOf(link!.type === 'link' ? link!.url : (definitions.get(link!.identifier) ?? '#'));
  return path !== undefined && isGuide(path) && conditionBefore(paragraph.children.slice(0, -1).map((child) => toString(child)).join('')) !== undefined;
}

/** 最初の段落を説明文とする。箇条書きから始まる場合は、その項目を並べる。 */
function summarize(nodes: RootContent[], definitions: Map<string, string>): Block[] {
  for (const node of nodes) {
    if (node.type === 'paragraph') return toBlocks(node, 0, definitions);
    if (node.type !== 'list') continue;
    const items = node.children.flatMap((item) => {
      const [first] = item.children;
      return first?.type === 'paragraph' && isProse(first) ? [{ ...item, children: [first] }] : [];
    });
    if (items.length) return toBlocks({ ...node, children: items }, 0, definitions);
  }
  return [];
}

/** リンクだけの文章、「Read:」とリンクだけの文章、進み先は、説明文としては採らない。 */
function isProse({ children }: Paragraph): boolean {
  if (children.some((child) => child.type === 'link' && child.url.startsWith('#') && children.at(-1) === child)) return false;
  const rest = children.filter((child) => child.type !== 'link').map((child) => toString(child));
  return !/^(\S{0,10}[：:])?$/.test(rest.join('').trim());
}

function toBlocks(node: Nodes, depth: number, definitions: Map<string, string>): Block[] {
  switch (node.type) {
    case 'paragraph': {
      const raw = toString(node);
      // 表は構文として解釈していないため、書かれた桁揃えのまま見せる。
      if (/^\s*\|.*\|\s*$/.test(raw.split('\n')[0]!) && raw.includes('\n')) return [{ kind: 'code', lines: raw.split('\n'), depth }];
      return [{ kind: 'text', runs: toRuns(node.children, definitions), depth }];
    }
    case 'heading':
      return [{ kind: 'text', runs: toRuns(node.children, definitions, { bold: true }), depth }];
    case 'list':
      return node.children.flatMap((item, index) => {
        const marker = node.ordered ? `${(node.start ?? 1) + index}.` : '•';
        const [first, ...rest] = item.children.flatMap((child) => toBlocks(child, depth + 1, definitions));
        if (first?.kind === 'text' && !first.marker) return [{ ...first, marker }, ...rest];
        return [{ kind: 'text', runs: [], depth: depth + 1, marker }, ...(first ? [first] : []), ...rest];
      });
    case 'blockquote':
      return node.children.flatMap((child) => toBlocks(child, depth + 1, definitions));
    case 'code':
      return [{ kind: 'code', lines: node.value.split('\n'), depth }];
    case 'html': {
      const value = node.value.replace(/<!--[^]*?-->/g, '').trim();
      return value ? [{ kind: 'code', lines: value.split('\n'), depth }] : [];
    }
    default:
      return [];
  }
}

function toRuns(nodes: PhrasingContent[], definitions: Map<string, string>, style: Style = {}): Run[] {
  return joinLines(collectRuns(nodes, definitions, style));
}

function collectRuns(nodes: PhrasingContent[], definitions: Map<string, string>, style: Style): Run[] {
  return nodes.flatMap((node): Run[] => {
    switch (node.type) {
      case 'text':
        return [{ ...style, text: node.value }];
      case 'inlineCode':
        return [{ ...style, text: node.value, code: true }];
      case 'break':
        return [{ ...style, text: HARD_BREAK }];
      case 'strong':
        return collectRuns(node.children, definitions, { ...style, bold: true });
      case 'emphasis':
        return collectRuns(node.children, definitions, { ...style, italic: true });
      case 'link':
      case 'linkReference': {
        const url = node.type === 'link' ? node.url : definitions.get(node.identifier);
        const file = url === undefined ? undefined : filePathOf(url);
        return collectRuns(node.children, definitions, { ...style, link: true, ...(file !== undefined && { file }) });
      }
      case 'image':
      case 'imageReference':
        return node.alt ? [{ ...style, text: `[${node.alt}]` }] : [];
      case 'html':
        return node.value.startsWith('<!--') ? [] : [{ ...style, text: /^<br\s*\/?>$/i.test(node.value) ? HARD_BREAK : node.value }];
      default:
        return [];
    }
  });
}

/** 書式の境目も含めて、改行を空白に置き換える。ただし日本語同士の間には空白を入れない。 */
function joinLines(runs: Run[]): Run[] {
  const all = runs.map((run) => run.text).join('');
  let offset = 0;
  return runs.map((run) => {
    const start = offset;
    offset += run.text.length;
    const text = run.text.replace(/\s*\n\s*/g, (space, index: number) => {
      const before = all.slice(0, start + index).trimEnd().at(-1) ?? '';
      const after = all.slice(start + index + space.length).trimStart()[0] ?? '';
      return /[^\x00-\xff]/.test(before) && /[^\x00-\xff]/.test(after) ? '' : ' ';
    });
    return { ...run, text: text.replaceAll(HARD_BREAK, '\n') };
  });
}

function startOf(node: Nodes): number {
  return node.position!.start.offset!;
}
