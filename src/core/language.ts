import type { Root } from 'mdast';
import { toString } from 'mdast-util-to-string';
import type { ReservedName } from './model';

export type Language = 'en' | 'ja';

/**
 * Skillの本文の言語。日本語以外は、すべて英語として扱う。
 * 日本語の文書にも、コマンドやコードの英字は多く含まれるため、割合で見分ける。
 */
export function languageOf(root: Root, fallback: Language = 'en'): Language {
  const text = root.children.map((node) => (node.type === 'yaml' ? '' : toString(node))).join('\n');
  const count = (pattern: RegExp) => text.match(pattern)?.length ?? 0;
  const japanese = count(/[\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Han}]/gu);
  const latin = count(/[a-z]/gi);
  if (!japanese && !latin) return fallback;
  return japanese && japanese >= latin * 0.1 ? 'ja' : 'en';
}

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
  },
  start: 'Start',
  end: 'End',
  open: 'Details',
  close: 'Close',
  more: (count) => `${count} more`,
  sections: (count) => (count === 1 ? '1 section' : `${count} sections`),
  repeated: 'Shown earlier',
  missingFile: 'File not found',
  diagramOf: (name) => `Workflow diagram of ${name}`,
  openFile: (path) => `Open ${path}`,
  toggle: (name, open) => `${open ? 'Hide' : 'Show'} details of "${name}"`,
};

/** SKILL.mdに書き加える文言。 */
export interface Wording {
  /** 終了へのリンクの文言。 */
  end: string;
  /** 進み先のリストの前に置く1行。次にどこへ進むかを見つけやすくし、内容の箇条書きとも区切る。 */
  lead: string;
  /** 資料へのリンクの前に置く言葉。 */
  read: string;
  run: string;
  newStep(count: number): string;
}

export const WORDINGS: Record<Language, Wording> = {
  en: { end: 'End', lead: 'Next:', read: 'Read: ', run: 'Run: ', newStep: (count) => (count > 1 ? `New step ${count}` : 'New step') },
  ja: { end: '終了', lead: '次の進み先：', read: '参照：', run: '実行：', newStep: (count) => `新しいステップ${count > 1 ? count : ''}` },
};
