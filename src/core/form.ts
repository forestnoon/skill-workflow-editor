import { RESERVED_HEADINGS, type FileReference, type ReservedName } from './model';
import { analyzeSkill, decode, inlineText } from './parse';
import { contentOf, regionOf, wholeContentOf } from './region';

export interface ConnectorForm {
  label: string;
  to: string;
}

export interface StepForm {
  id: string;
  title: string;
  content: string;
  /** 末尾のリストにあり、フォームで編集できる分岐。 */
  connectors: ConnectorForm[];
  /** 内容の文章に書かれた分岐。 */
  inlineConnectors: ConnectorForm[];
  /** 分岐がないとき、自動で進む先。 */
  autoTo?: string;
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
  title: string;
  sections: SectionForm[];
  steps: StepForm[];
}

/** 入力フォームに表示する値を、Markdownから取り出す。 */
export function readForm(source: string): SkillForm {
  const { doc, sections, titleNode } = analyzeSkill(source);
  return {
    name: doc.frontmatter?.name ?? '',
    description: doc.frontmatter?.description ?? '',
    title: titleNode ? inlineText(titleNode) : '',
    sections: RESERVED_HEADINGS.map((name) => {
      const section = sections.find((candidate) => candidate.reserved === name);
      return { name, exists: Boolean(section), content: section ? wholeContentOf(source, section) : '' };
    }),
    steps: doc.steps.map((step) => {
      const section = sections.find((candidate) => candidate.stepId === step.id)!;
      const connectors = regionOf(source, section).connectors.map(({ link }) => ({
        label: inlineText(link),
        to: decode(link.url.slice(1)),
      }));
      const outgoing = doc.edges.filter((edge) => edge.from === step.id);
      return {
        id: step.id,
        title: step.title,
        content: contentOf(source, section),
        connectors,
        inlineConnectors: outgoing
          .filter((edge) => !edge.auto && !connectors.some((c) => c.to === edge.to && c.label === edge.label))
          .map(({ label, to }) => ({ label, to })),
        autoTo: outgoing.find((edge) => edge.auto)?.to,
        incoming: doc.edges
          .filter((edge) => edge.to === step.id && edge.from !== step.id)
          .map(({ from, label }) => ({ from, label })),
        references: step.references.map(({ label, path }) => ({ label, path })),
      };
    }),
  };
}
