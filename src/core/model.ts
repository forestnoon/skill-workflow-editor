import type { Field } from './fields';
import type { Message } from './message';

/** 行・文字ともに0始まり。 */
export interface Position {
  line: number;
  character: number;
}

export interface Range {
  start: Position;
  end: Position;
}

export interface FileReference {
  label: string;
  path: string;
  range: Range;
  /** 「条件 → [資料](…)」の条件。 */
  condition?: string;
  /** 進み先のリストに書かれているか。ファイルには進めないため、注意で知らせる。 */
  asNext?: boolean;
}

/** SKILL.mdから参照する、Markdownの資料の概要。 */
export interface Guide {
  title?: string;
  description?: string;
  sections: { title: string; start: Position }[];
}

/** 書式つきの文章の一部。 */
export interface Run {
  text: string;
  bold?: boolean;
  italic?: boolean;
  code?: boolean;
  link?: boolean;
  /** SKILL.mdからの相対パスで表す、リンク先のファイル。 */
  file?: string;
}

/** depthは字下げの深さ。箇条書きの項目では、記号の分だけ1つ深くなる。 */
export type Block =
  | { kind: 'text'; runs: Run[]; depth: number; marker?: string }
  | { kind: 'code'; lines: string[]; depth: number };

/** ステップの中の、H3とその内容。 */
export interface Detail {
  title: Run[];
  blocks: Block[];
}

export interface StepContent {
  /** 閉じたカードにも表示する、最初の段落か箇条書き。 */
  summary: Block[];
  /** 最初のH3より前の内容。 */
  content: Block[];
  details: Detail[];
  /** 「Ask the user:」の下に並ぶ、先へ進む前にユーザーに確認すること。 */
  asks: Block[];
}

export interface Step extends StepContent {
  /** GitHubが見出しから生成するアンカーと同じ値。 */
  id: string;
  title: string;
  references: FileReference[];
  /** 確認することが箇条書きになっていない、「Ask the user:」の行。 */
  emptyAsks: Range[];
  /** 見出しの範囲。 */
  range: Range;
}

export const RESERVED_HEADINGS = ['overview', 'notes', 'examples', 'references'] as const;
export type ReservedName = (typeof RESERVED_HEADINGS)[number];

export interface ReservedItem {
  text: string;
  /** headingは項目をまとめる小見出し、nestedは入れ子の項目。 */
  kind: 'heading' | 'item' | 'nested';
}

export interface ReservedSection {
  name: ReservedName;
  items: ReservedItem[];
  range: Range;
}

/** 終了を表すリンク先（`#end`）であり、図の終了ノードのIDでもある。 */
export const END_ID = 'end';

export interface Edge {
  from: string;
  to: string;
  /** 分岐の条件。条件なしで進む場合は空文字。 */
  label: string;
}

export interface BrokenLink {
  target: string;
  range: Range;
}

export interface Frontmatter {
  name?: string;
  description?: string;
  /** nameとdescriptionも含む、書かれた順のすべての項目。 */
  fields: Field[];
  error?: string;
  range: Range;
}

export interface SkillDocument {
  title: string;
  frontmatter?: Frontmatter;
  steps: Step[];
  reserved: ReservedSection[];
  edges: Edge[];
  brokenLinks: BrokenLink[];
  /** H2の下ではない場所に、文章があるか。 */
  looseText: boolean;
  lineCount: number;
}

export interface Problem extends Message {
  code: string;
  /** infoは、書きかけの箇所を知らせる「注意」。 */
  severity: 'error' | 'warning' | 'info';
  /** 値を埋め込んだ、英語の文。 */
  message: string;
  range: Range;
  /** 特定のステップの問題であれば、そのID。 */
  step?: string;
}
