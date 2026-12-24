import type { Nodes, Root } from 'mdast';
import type { Guide, Position } from './model';
import { inlineText, parseMarkdown, readFrontmatter } from './parse';

/** 枝分かれしたカードで概要を見せる、Markdownの資料かどうか。スクリプトなどは、ステップのカードに名前だけを並べる。 */
export function isGuide(path: string): boolean {
  return /\.(?:md|markdown)$/i.test(path);
}

/** 資料のうち、カードに表示する題名、概要、見出しを取り出す。 */
export function parseGuide(source: string): Guide {
  const root = parseMarkdown(source);
  const headings = root.children.filter((node) => node.type === 'heading');
  const title = headings.find((heading) => heading.depth === 1);
  // H2のない資料では、代わりに一番大きな見出しを並べる。
  const rest = headings.filter((heading) => heading !== title);
  const depth = Math.max(2, Math.min(...rest.map((heading) => heading.depth)));
  return {
    title: title && inlineText(title),
    description: readFrontmatter(source, root)?.description ?? opening(root),
    sections: rest.filter((heading) => heading.depth <= depth).map((heading) => ({ title: inlineText(heading), start: startOf(heading) })),
  };
}

/** frontmatterに説明がなければ、冒頭の文章を概要とみなす。箇条書きや表から始まる資料では、推測しない。 */
function opening(root: Root): string | undefined {
  const first = root.children.find(({ type }) => !['yaml', 'heading', 'html', 'definition', 'thematicBreak'].includes(type));
  const paragraph = first?.type === 'blockquote' ? first.children[0] : first;
  if (paragraph?.type !== 'paragraph') return undefined;
  const text = inlineText(paragraph);
  return text && !/[：:]$|^\|/.test(text) ? text : undefined;
}

function startOf(node: Nodes): Position {
  const { line, column } = node.position!.start;
  return { line: line - 1, character: column - 1 };
}
