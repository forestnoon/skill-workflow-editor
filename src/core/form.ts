import { RESERVED_HEADINGS, type FileReference, type ReservedName } from './model';
import type { Field } from './fields';
import { analyzeSkill, conditionOf, decode, inlineText, type Section } from './parse';
import { asksOf, contentOf, normalize, regionOf, wholeContentOf } from './region';

export interface ConnectorForm {
  /** 条件なしの場合は空文字。 */
  label: string;
  to: string;
}

/** ステップの内容に書かれたH3。 */
export interface DetailForm {
  title: string;
  /** 内容の中での、見出しの行の先頭の位置。 */
  offset: number;
  /** ファイル内での行。0始まり。 */
  line: number;
}

export interface StepForm {
  id: string;
  title: string;
  content: string;
  details: DetailForm[];
  /** 末尾にあり、フォームで編集できる、ユーザーに確認すること。1行に1つ。 */
  asks: string;
  /** 内容の途中に書かれた、ユーザーに確認すること。 */
  inlineAsks: string[];
  /** 末尾のリストにあり、フォームで編集できる進み先。 */
  connectors: ConnectorForm[];
  /** 内容の文章に書かれた進み先。 */
  inlineConnectors: ConnectorForm[];
  references: Pick<FileReference, 'label' | 'path'>[];
}

export interface SectionForm {
  name: ReservedName;
  exists: boolean;
  content: string;
}

export interface SkillForm {
  name: string;
  description: string;
  /** nameとdescription以外の、frontmatterの項目。 */
  fields: Field[];
  title: string;
  sections: SectionForm[];
  steps: StepForm[];
}

/** 入力フォームに表示する値を、Markdownから取り出す。 */
export function readForm(source: string): SkillForm {
  const { doc, sections, titleNode } = analyzeSkill(source);
  const titles = new Map(doc.steps.map((step) => [step.id, step.title]));
  return {
    name: doc.frontmatter?.name ?? '',
    description: doc.frontmatter?.description ?? '',
    fields: (doc.frontmatter?.fields ?? []).filter(({ key }) => key !== 'name' && key !== 'description'),
    title: titleNode ? inlineText(titleNode) : '',
    sections: RESERVED_HEADINGS.map((name) => {
      const section = sections.find((candidate) => candidate.reserved === name);
      return { name, exists: Boolean(section), content: section ? wholeContentOf(source, section) : '' };
    }),
    steps: doc.steps.map((step) => {
      const section = sections.find((candidate) => candidate.stepId === step.id)!;
      const { asks, connectors: written } = regionOf(source, section);
      const connectors = written.map((connector) => {
        const to = decode(connector.link.url.slice(1));
        return { label: conditionOf(connector, to, titles.get(to)), to };
      });
      const inlineConnectors = doc.edges
        .filter((edge) => edge.from === step.id && !connectors.some((c) => c.to === edge.to && c.label === edge.label))
        .map(({ label, to }) => ({ label, to }));
      return {
        id: step.id,
        title: step.title,
        content: contentOf(source, section),
        details: detailsOf(source, section),
        asks: asks?.lines.join('\n') ?? '',
        inlineAsks: asksOf(source, section)
          .lists.filter(({ list }) => list.position!.end.offset !== asks?.end)
          .flatMap(({ items }) => items.map(inlineText)),
        connectors,
        inlineConnectors,
        references: step.references.map(({ label, path }) => ({ label, path })),
      };
    }),
  };
}

function detailsOf(source: string, section: Section): DetailForm[] {
  const { content } = regionOf(source, section);
  if (!content) return [];
  return section.body.flatMap((node) => {
    if (node.type !== 'heading' || node.depth !== 3) return [];
    const { start, end } = node.position!;
    // 内容は改行や先頭の空行を整えて表示するため、同じ整え方をした文字数で数える。
    const until = normalize(source.slice(content.start, end.offset)).length;
    const offset = until - normalize(source.slice(start.offset, end.offset)).length;
    return [{ title: inlineText(node), offset, line: start.line - 1 }];
  });
}
