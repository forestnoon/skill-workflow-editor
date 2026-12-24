import { RESERVED_HEADINGS, type FileReference, type ReservedName } from './model';
import { fieldBlock, readFields, type Field } from './fields';
import { analyzeSkill, conditionOf, decode, inlineText } from './parse';
import { contentOf, regionOf, wholeContentOf } from './region';

export interface ConnectorForm {
  /** 条件なしの場合は空文字。 */
  label: string;
  to: string;
}

export interface StepForm {
  id: string;
  title: string;
  content: string;
  /** 末尾のリストにあり、フォームで編集できる進み先。 */
  connectors: ConnectorForm[];
  /** 内容の文章に書かれた進み先。 */
  inlineConnectors: ConnectorForm[];
  incoming: { from: string; label: string }[];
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
  const { doc, root, sections, titleNode } = analyzeSkill(source);
  const titles = new Map(doc.steps.map((step) => [step.id, step.title]));
  return {
    name: doc.frontmatter?.name ?? '',
    description: doc.frontmatter?.description ?? '',
    fields: readFields(fieldBlock(source, root)).filter(({ key }) => key !== 'name' && key !== 'description'),
    title: titleNode ? inlineText(titleNode) : '',
    sections: RESERVED_HEADINGS.map((name) => {
      const section = sections.find((candidate) => candidate.reserved === name);
      return { name, exists: Boolean(section), content: section ? wholeContentOf(source, section) : '' };
    }),
    steps: doc.steps.map((step) => {
      const section = sections.find((candidate) => candidate.stepId === step.id)!;
      const connectors = regionOf(source, section).connectors.map((connector) => {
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
        connectors,
        inlineConnectors,
        incoming: doc.edges
          .filter((edge) => edge.to === step.id && edge.from !== step.id)
          .map(({ from, label }) => ({ from, label })),
        references: step.references.map(({ label, path }) => ({ label, path })),
      };
    }),
  };
}
