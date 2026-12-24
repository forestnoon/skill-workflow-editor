import GithubSlugger from 'github-slugger';
import type { Heading, Nodes, Root, RootContent } from 'mdast';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { frontmatterFromMarkdown } from 'mdast-util-frontmatter';
import { toString } from 'mdast-util-to-string';
import { frontmatter } from 'micromark-extension-frontmatter';
import { parse as parseYaml } from 'yaml';
import { stepContent } from './content';
import { fieldBlock, readFields } from './fields';
import { asksOf, isLead } from './region';
import {
  END_ID,
  RESERVED_HEADINGS,
  type BrokenLink,
  type Edge,
  type FileReference,
  type Frontmatter,
  type Range,
  type ReservedItem,
  type ReservedName,
  type ReservedSection,
  type SkillDocument,
  type Step,
} from './model';

export interface Section {
  heading: Heading;
  body: RootContent[];
  /** 予約見出しの場合は空。 */
  stepId?: string;
  reserved?: ReservedName;
  /** 本文からリンクしているファイル。 */
  references: FileReference[];
}

export interface Analysis {
  doc: SkillDocument;
  sections: Section[];
  /** H2以外も含む、すべての見出しのアンカー。 */
  anchors: Set<string>;
  root: Root;
  /** 図のタイトルになる、最初のH1。 */
  titleNode?: Heading;
}

interface Link {
  label: string;
  /** 「条件 → [行き先](#…)」の条件。矢印がなければundefined。 */
  condition?: string;
  url: string;
  range: Range;
}

export function parseSkill(source: string): SkillDocument {
  return analyzeSkill(source).doc;
}

export function parseMarkdown(source: string): Root {
  return fromMarkdown(source, {
    extensions: [frontmatter(['yaml'])],
    mdastExtensions: [frontmatterFromMarkdown(['yaml'])],
  });
}

export function analyzeSkill(source: string): Analysis {
  const root = parseMarkdown(source);

  const { anchors, definitions } = collectTargets(root);
  const { titleNode, sections } = splitSections(root);
  const matter = readFrontmatter(source, root);

  const steps: Step[] = [];
  const reserved: ReservedSection[] = [];
  const stepLinks = new Map<string, Link[]>();

  for (const section of sections) {
    const { heading, body } = section;
    const links = collectLinks(body, definitions);
    const next = body.find((node, index) => node.type === 'list' && index > 0 && isLead(body[index - 1]!));
    section.references = links.filter((link) => isFilePath(link.url)).map((link) => toFileReference(link, next));
    const name = reservedName(heading);
    if (name) {
      section.reserved = name;
      reserved.push({ name, items: body.flatMap((node, index) => toItems(node, body[index + 1])), range: rangeOf(heading) });
      continue;
    }
    const id = anchors.get(heading)!;
    section.stepId = id;
    stepLinks.set(id, links.filter((link) => link.url.startsWith('#')));
    steps.push({
      id,
      title: inlineText(heading),
      ...stepContent(source, section, definitions),
      references: section.references,
      emptyAsks: asksOf(source, section).empty.map(rangeOf),
      range: rangeOf(heading),
    });
  }

  const anchorSet = new Set(anchors.values());
  const { edges, brokenLinks } = connect(steps, stepLinks, anchorSet);

  const doc: SkillDocument = {
    title: (titleNode && inlineText(titleNode)) || matter?.name || '',
    frontmatter: matter,
    steps,
    reserved,
    edges,
    brokenLinks,
    looseText: hasLooseText(root, sections),
    lineCount: source.replace(/\r?\n$/, '').split('\n').length,
  };
  return { doc, sections, anchors: anchorSet, root, titleNode };
}

function hasLooseText(root: Root, sections: Section[]): boolean {
  const body = new Set(sections.flatMap((section) => section.body));
  return root.children.some((node) => !body.has(node) && !['yaml', 'heading', 'html', 'definition', 'thematicBreak'].includes(node.type));
}

function connect(steps: Step[], stepLinks: Map<string, Link[]>, anchors: Set<string>) {
  const titles = new Map(steps.map((step) => [step.id, step.title]));
  const edges: Edge[] = [];
  const brokenLinks: BrokenLink[] = [];

  for (const step of steps) {
    for (const link of stepLinks.get(step.id) ?? []) {
      const target = decode(link.url.slice(1));
      if (target === END_ID || titles.has(target)) {
        const edge = { from: step.id, to: target, label: conditionOf(link, target, titles.get(target)) };
        if (!edges.some((e) => e.from === edge.from && e.to === edge.to && e.label === edge.label)) {
          edges.push(edge);
        }
      } else if (!anchors.has(target)) {
        // 予約見出しやH3などへのリンクは、コネクタではないだけで正しいリンク。
        brokenLinks.push({ target, range: link.range });
      }
    }
  }

  return { edges, brokenLinks };
}

/**
 * 矢印の前に書かれた条件を返す。矢印がなければ、行き先の名前と違うリンクの文言を条件とみなす。
 * 条件なしで進む場合は空文字を返す。
 */
export function conditionOf(
  { label, condition }: Pick<Link, 'label' | 'condition'>,
  target: string,
  title: string | undefined,
): string {
  if (condition !== undefined) return condition;
  const unconditional = target === END_ID ? label.toLowerCase() === END_ID : label === title;
  return unconditional ? '' : label;
}

/** 矢印で終わる文章から、矢印を除いた条件を取り出す。矢印で終わらなければundefined。 */
export function conditionBefore(text: string): string | undefined {
  const match = /^(.*?)\s*(?:→|-+>)\s*$/s.exec(text);
  return match ? match[1]!.trim().replace(/\s+/g, ' ') : undefined;
}

/** GitHubは全階層の見出しを通して重複を数えるため、H2以外も含めてアンカーを求める。 */
function collectTargets(root: Root) {
  const slugger = new GithubSlugger();
  const anchors = new Map<Heading, string>();
  const definitions = new Map<string, string>();
  walk(root, (node) => {
    if (node.type === 'heading') anchors.set(node, slugger.slug(toString(node)));
    if (node.type === 'definition' && !definitions.has(node.identifier)) {
      definitions.set(node.identifier, node.url);
    }
  });
  return { anchors, definitions };
}

function splitSections(root: Root) {
  let titleNode: Heading | undefined;
  let current: Section | undefined;
  const sections: Section[] = [];
  for (const node of root.children) {
    if (node.type === 'heading' && node.depth === 1) {
      titleNode ??= node;
      current = undefined;
    } else if (node.type === 'heading' && node.depth === 2) {
      current = { heading: node, body: [], references: [] };
      sections.push(current);
    } else {
      current?.body.push(node);
    }
  }
  return { titleNode, sections };
}

export function readFrontmatter(source: string, root: Root): Frontmatter | undefined {
  const node = root.children[0];
  if (node?.type !== 'yaml') return undefined;
  const range = rangeOf(node);
  try {
    const data: unknown = parseYaml(node.value);
    const field = (key: string) => {
      const value = (data as Record<string, unknown> | null)?.[key];
      return typeof value === 'string' && value.trim() ? value.trim() : undefined;
    };
    return { name: field('name'), description: field('description'), fields: readFields(fieldBlock(source, root)), range };
  } catch (error) {
    return { fields: [], error: error instanceof Error ? error.message.split('\n')[0] : String(error), range };
  }
}

function reservedName(heading: Heading): ReservedName | undefined {
  const text = inlineText(heading).toLowerCase();
  return RESERVED_HEADINGS.find((name) => name === text);
}

function collectLinks(body: RootContent[], definitions: Map<string, string>): Link[] {
  const links: Link[] = [];
  /** 同じ行の、直前の行き先か資料より後ろにある文章。 */
  let before = '';
  const visit = (node: Nodes): void => {
    if (node.type === 'paragraph' || node.type === 'heading' || node.type === 'tableCell') before = '';
    const url =
      node.type === 'link' ? node.url : node.type === 'linkReference' ? definitions.get(node.identifier) : undefined;
    const condition = conditionBefore(before);
    if (url) links.push({ label: inlineText(node), condition, url, range: rangeOf(node) });
    // 条件の中で触れているだけの資料は、条件の一部として残す。
    if (url?.startsWith('#') || (url && condition !== undefined)) {
      before = '';
    } else if (!url && 'children' in node) {
      node.children.forEach(visit);
    } else {
      const text = before + (node.type === 'break' ? '\n' : toString(node));
      before = text.slice(text.lastIndexOf('\n') + 1).replace(links.length ? /^[\s、。，．,;；]+/ : /^\s+/, '');
    }
  };
  body.forEach(visit);
  return links;
}

function isFilePath(url: string): boolean {
  return !url.startsWith('#') && !url.startsWith('//') && !/^[a-z][a-z\d+.-]*:/i.test(url);
}

/** リンク先がファイルなら、その相対パス。 */
export function filePathOf(url: string): string | undefined {
  return isFilePath(url) ? normalizePath(decode(url.replace(/[?#].*$/, ''))) : undefined;
}

function toFileReference({ label, url, range, condition }: Link, next: RootContent | undefined): FileReference {
  const path = filePathOf(url)!;
  const listed = next && rangeOf(next);
  const asNext = listed && range.start.line >= listed.start.line && range.start.line <= listed.end.line;
  return { label: label || path, path, range, ...(condition && { condition }), ...(asNext && { asNext }) };
}

/** `./a.md`と`a.md`を同じ資料として扱えるように揃える。 */
export function normalizePath(path: string): string {
  return path.replace(/^(?:\.\/+)+(?=.)/, '').replace(/\/(?:\.\/+)+/g, '/');
}

function toItems(node: RootContent, next?: RootContent): ReservedItem[] {
  if (isSubheading(node, next)) return [{ text: inlineText(node), kind: 'heading' }];
  const items = (lines: string[]) => lines.map((text): ReservedItem => ({ text, kind: 'item' }));
  switch (node.type) {
    case 'list':
      // 入れ子の項目は、親の項目とつながって読めなくならないよう、別の項目に分ける。
      return node.children.flatMap(({ children }) =>
        children.flatMap((child) => {
          if (child.type === 'list') return toItems(child).map(({ text }): ReservedItem => ({ text, kind: 'nested' }));
          return child.type === 'paragraph' ? items([inlineText(child)].filter(Boolean)) : toItems(child);
        }),
      );
    case 'code':
      return items(node.value.split('\n').filter((line) => line.trim()));
    case 'definition':
    case 'html':
    case 'thematicBreak':
      return [];
    default:
      return items(
        toString(node)
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean),
      );
  }
}

/** 見出しのほか、太字だけの段落と、箇条書きの直前にある「〜：」の1行も、小見出しとして扱う。 */
function isSubheading(node: RootContent, next?: RootContent): boolean {
  if (node.type === 'heading') return true;
  if (node.type !== 'paragraph') return false;
  if (node.children.length === 1 && node.children[0]!.type === 'strong') return true;
  return next?.type === 'list' && /^.+[：:]$/.test(toString(node).trim());
}

/** 改行を空白に置き換える。ただし日本語同士の間には空白を入れない。 */
export function inlineText(node: Nodes): string {
  return toString(node)
    .trim()
    .replace(/([^\x00-\xff])\s*\n\s*(?=[^\x00-\xff])/g, '$1')
    .replace(/\s+/g, ' ');
}

export function walk(node: Nodes, visit: (node: Nodes) => void): void {
  visit(node);
  if ('children' in node) for (const child of node.children) walk(child, visit);
}

export function decode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function rangeOf(node: Nodes): Range {
  const { start, end } = node.position!;
  return {
    start: { line: start.line - 1, character: start.column - 1 },
    end: { line: end.line - 1, character: end.column - 1 },
  };
}
