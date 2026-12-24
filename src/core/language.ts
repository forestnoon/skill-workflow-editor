import type { ReservedName } from './model';

/** 図の中の文言。予約見出しなど、Markdownに書く言葉と揃うよう、本文の言語にかかわらず英語にする。 */
export interface Labels {
  basics: string;
  panels: Record<ReservedName, string>;
  /** frontmatterの項目名。ここにない項目は、書かれた名前のまま表示する。 */
  fields: Record<string, string>;
  /** 検査で見つかった問題のうち、カードの上でも知らせるもの。 */
  notices: Record<string, string>;
  start: string;
  end: string;
  open: string;
  close: string;
  more(count: number): string;
  /** 資料の見出しの数。 */
  sections(count: number): string;
  /** 前にも出てきたため、中身を省いた資料に添える。 */
  repeated: string;
  missingFile: string;
  /** ユーザーに確認することを並べたカードの見出し。 */
  ask: string;
  diagramOf(name: string): string;
  openFile(path: string): string;
  toggle(name: string, open: boolean): string;
}

export const LABELS: Labels = {
  basics: 'Basics',
  panels: { overview: 'Prerequisites', notes: 'Notes', examples: 'Examples', references: 'References' },
  fields: {
    name: 'Name',
    description: 'Description',
    license: 'License',
    compatibility: 'Compatibility',
    metadata: 'Metadata',
    'allowed-tools': 'Pre-approved tools',
  },
  notices: {
    'unreachable-step': 'Not reachable from the start',
    'undecided-step': 'Next step not decided',
    'missing-condition': 'Missing condition',
    'file-as-next': 'A file is not a next step',
    'empty-ask': 'List what to ask the user',
  },
  start: 'Start',
  end: 'End',
  open: 'Details',
  close: 'Close',
  more: (count) => `${count} more`,
  sections: (count) => (count === 1 ? '1 section' : `${count} sections`),
  repeated: 'Shown earlier',
  missingFile: 'File not found',
  ask: 'Ask the user',
  diagramOf: (name) => `Workflow diagram of ${name}`,
  openFile: (path) => `Open ${path}`,
  toggle: (name, open) => `${open ? 'Hide' : 'Show'} details of "${name}"`,
};

/** SKILL.mdに書き加える文言。同じ書き方に揃うよう、本文の言語にかかわらず英語にする。 */
export const WORDING = {
  /** 終了へのリンクの文言。 */
  end: 'End',
  /** 進み先のリストの前に置く1行。次にどこへ進むかを見つけやすくし、内容の箇条書きとも区切る。 */
  lead: 'Next:',
  /** ユーザーに確認することのリストの前に置く1行。 */
  ask: 'Ask the user:',
  /** 資料へのリンクの前に置く言葉。 */
  read: 'Read: ',
  run: 'Run: ',
  newStep: (count: number) => (count > 1 ? `New step ${count}` : 'New step'),
};
