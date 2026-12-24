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
}

export interface Step {
  /** GitHubが見出しから生成するアンカーと同じ値。 */
  id: string;
  title: string;
  /** カードに表示する、本文の最初の段落。 */
  summary: string;
  references: FileReference[];
  /** 見出しの範囲。 */
  range: Range;
}

export const RESERVED_HEADINGS = ['overview', 'notes', 'examples', 'references'] as const;
export type ReservedName = (typeof RESERVED_HEADINGS)[number];

export interface ReservedSection {
  name: ReservedName;
  items: string[];
  range: Range;
}

/** 終了を表すリンク先（`#end`）であり、図の終了ノードのIDでもある。 */
export const END_ID = 'end';

export interface Edge {
  from: string;
  to: string;
  /** 分岐の条件。自動でつながった場合は空文字。 */
  label: string;
  /** リンクがないため、次のステップへ自動でつながったかどうか。 */
  auto: boolean;
}

export interface BrokenLink {
  target: string;
  range: Range;
}

export interface Frontmatter {
  name?: string;
  description?: string;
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
  lineCount: number;
}

export interface Problem {
  code: string;
  severity: 'error' | 'warning';
  message: string;
  range: Range;
}
