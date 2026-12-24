import type { Nodes } from 'mdast';
import { fieldBlock, readFields } from './fields';
import { analyzeSkill, decode, normalizePath, walk } from './parse';

/** 元のSkillにあり、書き直した文章には見当たらないもの。 */
export interface Missing {
  kind: 'frontmatter' | 'code' | 'link';
  text: string;
  /** 元のSkillでの位置。0始まり。 */
  line: number;
}

/**
 * 書き直しで落ちやすい、コード、リンク、frontmatterの値を機械的に見比べる。
 * 文章の意味までは比べられないため、何も見つからなくても、抜けがないとは限らない。
 */
export function findMissing(original: string, rewritten: string): Missing[] {
  const before = analyzeSkill(original);
  const after = analyzeSkill(rewritten);
  const missing = new Map<string, Missing>();
  const report = (kind: Missing['kind'], text: string, line: number) => {
    if (!missing.has(`${kind}\n${text}`)) missing.set(`${kind}\n${text}`, { kind, text, line });
  };

  const fields = new Map(readFields(fieldBlock(rewritten, after.root)).map(({ key, value }) => [key, value]));
  for (const { key, value } of readFields(fieldBlock(original, before.root))) {
    if (value && value !== fields.get(key)) report('frontmatter', key, before.doc.frontmatter!.range.start.line);
  }

  const urls = new Set<string>();
  walk(after.root, (node) => {
    if ('url' in node) urls.add(targetOf(node.url));
  });
  walk(before.root, (node: Nodes) => {
    const line = (node.position?.start.line ?? 1) - 1;
    if (node.type === 'inlineCode' && !rewritten.includes(node.value)) report('code', node.value, line);
    if (node.type === 'code') {
      const lost = node.value.split('\n').find((text) => text.trim() && !rewritten.includes(text.trim()));
      if (lost !== undefined) report('code', lost.trim(), line);
    }
    // ページ内リンクは、見出しを組み替えると変わるため比べない。
    if ('url' in node && !node.url.startsWith('#') && !urls.has(targetOf(node.url))) report('link', targetOf(node.url), line);
  });
  return [...missing.values()];
}

function targetOf(url: string): string {
  return normalizePath(decode(url));
}
