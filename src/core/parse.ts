import GithubSlugger from 'github-slugger';
import type { Heading, Nodes, Root, RootContent } from 'mdast';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { frontmatterFromMarkdown } from 'mdast-util-frontmatter';
import { toString } from 'mdast-util-to-string';
import { frontmatter } from 'micromark-extension-frontmatter';
import { parse as parseYaml } from 'yaml';
import {
  END_ID,
  END_TITLE,
  RESERVED_HEADINGS,
  type BrokenLink,
  type Edge,
  type FileReference,
  type Frontmatter,
  type Range,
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
  url: string;
  range: Range;
}

export function parseSkill(source: string): SkillDocument {
  return analyzeSkill(source).doc;
}

export function analyzeSkill(source: string): Analysis {
  const root = fromMarkdown(source, {
    extensions: [frontmatter(['yaml'])],
    mdastExtensions: [frontmatterFromMarkdown(['yaml'])],
  });

  const { anchors, definitions } = collectTargets(root);
  const { titleNode, sections } = splitSections(root);
  const matter = readFrontmatter(root);

  const steps: Step[] = [];
  const reserved: ReservedSection[] = [];
  const stepLinks = new Map<string, Link[]>();

  for (const section of sections) {
    const { heading, body } = section;
    const name = reservedName(heading);
    if (name) {
      section.reserved = name;
      reserved.push({ name, items: body.flatMap(toItems), range: rangeOf(heading) });
      continue;
    }
    const id = anchors.get(heading)!;
    section.stepId = id;
    const links = body.flatMap((node) => collectLinks(node, definitions));
    stepLinks.set(id, links.filter((link) => link.url.startsWith('#')));
    steps.push({
      id,
      title: inlineText(heading),
      summary: summarize(body),
      references: links.filter((link) => isFilePath(link.url)).map(toFileReference),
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
    lineCount: source.replace(/\r?\n$/, '').split('\n').length,
  };
  return { doc, sections, anchors: anchorSet, root, titleNode };
}

function connect(steps: Step[], stepLinks: Map<string, Link[]>, anchors: Set<string>) {
  const titles = new Map(steps.map((step) => [step.id, step.title]));
  const edges: Edge[] = [];
  const brokenLinks: BrokenLink[] = [];

  for (const step of steps) {
    for (const link of stepLinks.get(step.id) ?? []) {
      const target = decode(link.url.slice(1));
      if (target === END_ID || titles.has(target)) {
        const edge = { from: step.id, to: target, label: conditionOf(link.label, target, titles.get(target)) };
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

/** リンクの文言が行き先の名前と同じなら、条件なしで進むものとして空文字を返す。 */
export function conditionOf(label: string, target: string, title: string | undefined): string {
  const unconditional = target === END_ID ? label === END_TITLE || label.toLowerCase() === END_ID : label === title;
  return unconditional ? '' : label;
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
      current = { heading: node, body: [] };
      sections.push(current);
    } else {
      current?.body.push(node);
    }
  }
  return { titleNode, sections };
}

function readFrontmatter(root: Root): Frontmatter | undefined {
  const node = root.children[0];
  if (node?.type !== 'yaml') return undefined;
  const range = rangeOf(node);
  try {
    const data: unknown = parseYaml(node.value);
    const field = (key: string) => {
      const value = (data as Record<string, unknown> | null)?.[key];
      return typeof value === 'string' && value.trim() ? value.trim() : undefined;
    };
    return { name: field('name'), description: field('description'), range };
  } catch (error) {
    return { error: error instanceof Error ? error.message.split('\n')[0] : String(error), range };
  }
}

function reservedName(heading: Heading): ReservedName | undefined {
  const text = inlineText(heading).toLowerCase();
  return RESERVED_HEADINGS.find((name) => name === text);
}

function collectLinks(node: Nodes, definitions: Map<string, string>): Link[] {
  const links: Link[] = [];
  walk(node, (child) => {
    const url =
      child.type === 'link'
        ? child.url
        : child.type === 'linkReference'
          ? definitions.get(child.identifier)
          : undefined;
    if (url) links.push({ label: inlineText(child), url, range: rangeOf(child) });
  });
  return links;
}

function isFilePath(url: string): boolean {
  return !url.startsWith('#') && !url.startsWith('//') && !/^[a-z][a-z\d+.-]*:/i.test(url);
}

function toFileReference({ label, url, range }: Link): FileReference {
  const path = decode(url.replace(/[?#].*$/, ''));
  return { label: label || path, path, range };
}

/** リンクだけの段落や「参照：」とリンクだけの段落は、説明文としては採らない。 */
function summarize(body: RootContent[]): string {
  const paragraph = body.find(
    (node) =>
      node.type === 'paragraph' &&
      !/^(\S{0,10}[：:])?$/.test(
        node.children
          .filter((child) => child.type !== 'link')
          .map((child) => toString(child))
          .join('')
          .trim(),
      ),
  );
  return paragraph ? inlineText(paragraph) : '';
}

function toItems(node: RootContent): string[] {
  switch (node.type) {
    case 'list':
      return node.children.map(inlineText).filter(Boolean);
    case 'code':
      return node.value.split('\n').filter((line) => line.trim());
    case 'definition':
    case 'html':
    case 'thematicBreak':
      return [];
    default:
      return toString(node)
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);
  }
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
