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

/** 図の中の文言。VS Codeがない環境でも図を作れるよう、翻訳をここに持つ。 */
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
  diagramOf(name: string): string;
  openFile(path: string): string;
  toggle(name: string, open: boolean): string;
}

export const LABELS: Record<Language, Labels> = {
  en: {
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
    },
    start: 'Start',
    end: 'End',
    open: 'Details',
    close: 'Close',
    more: (count) => `${count} more`,
    diagramOf: (name) => `Workflow diagram of ${name}`,
    openFile: (path) => `Open ${path}`,
    toggle: (name, open) => `${open ? 'Hide' : 'Show'} details of "${name}"`,
  },
  ja: {
    basics: '基本情報',
    panels: { overview: '前提条件', notes: '注意事項', examples: '例', references: '参照資料' },
    fields: {
      name: '名前',
      description: '説明',
      license: 'ライセンス',
      compatibility: '動作環境',
      metadata: '付加情報',
      'allowed-tools': '確認なしで使えるツール',
    },
    notices: {
      'unreachable-step': '開始地点からたどり着けません',
      'undecided-step': '進み先が未定です',
      'missing-condition': '条件が書かれていません',
    },
    start: '開始',
    end: '終了',
    open: '詳細',
    close: '閉じる',
    more: (count) => `ほか${count}件`,
    diagramOf: (name) => `${name}のワークフロー図`,
    openFile: (path) => `${path}を開く`,
    toggle: (name, open) => `「${name}」の${open ? '詳細を閉じる' : '詳細を見る'}`,
  },
};

/** SKILL.mdに書き加える文言。 */
export interface Wording {
  /** 進み先のリストの前に置く1行。次にどこへ進むかを見つけやすくし、内容の箇条書きとも区切る。 */
  lead: string;
  /** 資料へのリンクの前に置く言葉。 */
  read: string;
  run: string;
  newStep(count: number): string;
}

export const WORDINGS: Record<Language, Wording> = {
  en: { lead: 'Next:', read: 'Read: ', run: 'Run: ', newStep: (count) => (count > 1 ? `New step ${count}` : 'New step') },
  ja: { lead: '次の進み先：', read: '参照：', run: '実行：', newStep: (count) => `新しいステップ${count > 1 ? count : ''}` },
};
