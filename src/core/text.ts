import type { Run } from './model';

/**
 * CIなど画面のない環境でも同じ図を作れるよう、文字幅はフォントを使わずに見積もる。
 * 実際の描画がはみ出さないよう、やや広めの値にしている。
 */
export function measure(text: string, fontSize: number): number {
  let em = 0;
  for (const char of text) {
    if (!/[\x20-\x7e\uff61-\uff9f]/.test(char)) em += 1;
    else if (/[MW@%mw]/.test(char)) em += 0.9;
    else if (/[A-Z&]/.test(char)) em += 0.68;
    else if (/[ iljI.,:;'|!]/.test(char)) em += 0.31;
    else if (/[frt()[\]"/-]/.test(char)) em += 0.42;
    else em += 0.57;
  }
  return em * fontSize;
}

function measureRun(text: string, { bold, code }: Omit<Run, 'text'>, fontSize: number): number {
  if (code) return [...text].reduce((em, char) => em + (/[\x20-\x7e]/.test(char) ? 0.6 : 1), 0) * fontSize;
  return measure(text, fontSize) * (bold ? 1.06 : 1);
}

const NO_LINE_START = /^[、。，．・：；？！）」』】〉》〕ーぁぃぅぇぉっゃゅょァィゥェォッャュョ]$/;

const NO_LINE_END = /^[（「『【〈《〔]$/;

/**
 * 書式を保ったまま、すべての文字を幅に収まる行に分ける。
 * 英単語は途中で切らず、日本語は1文字ずつ折り返せるようにする。
 */
export function wrapRuns(runs: Run[], maxWidth: number, fontSize: number): Run[][] {
  const text = runs.map((run) => run.text).join('');
  const owners = runs.flatMap((run) => Array.from({ length: run.text.length }, () => run));
  /** 1つの単語の途中で書式が変わることもあるため、書式ごとに区切る。 */
  const split = (start: number, end: number): Run[] => {
    const parts: Run[] = [];
    for (let index = start; index < end; ) {
      const run = owners[index]!;
      let next = index + 1;
      while (next < end && owners[next] === run) next++;
      parts.push({ ...run, text: text.slice(index, next) });
      index = next;
    }
    return parts;
  };
  const widthOf = (start: number, end: number) =>
    split(start, end).reduce((sum, run) => sum + measureRun(run.text, run, fontSize), 0);

  const range = (start: number, value: string) => ({ start, end: start + value.length });
  const fits = ({ start, end }: { start: number; end: number }) => widthOf(start, end) <= maxWidth;
  const tokens = [...text.matchAll(/\n|[\x21-\x7e]+|[^\S\n]+|[^\x21-\x7e\s]/gu)].flatMap(({ 0: word, index }) => {
    const whole = range(index, word);
    if (fits(whole)) return [whole];
    // 1行に入らないパスやURLは区切りの後ろで分け、それでも入らなければ1文字ずつ分ける。
    return [...word.matchAll(/[^/_.=&?-]*[/_.=&?-]+|[^/_.=&?-]+/g)].flatMap(({ 0: part, index: offset }) => {
      const piece = range(index + offset, part);
      return fits(piece) ? [piece] : [...part].map((char, at) => range(piece.start + at, char));
    });
  });

  const lines: Run[][] = [];
  let start = 0;
  let width = 0;
  const finish = (end: number, next: number) => {
    while (end > start && /\s/.test(text[end - 1]!)) end--;
    lines.push(split(start, end));
    while (next < text.length && /[^\S\n]/.test(text[next]!)) next++;
    start = next;
  };
  tokens.forEach((token, index) => {
    const value = text.slice(token.start, token.end);
    if (value === '\n') {
      finish(token.start, token.end);
      width = 0;
      return;
    }
    if (token.start < start) return;
    const size = widthOf(token.start, token.end);
    if (token.start > start && value.trim() && !NO_LINE_START.test(value) && width + size > maxWidth) {
      const previous = tokens[index - 1]!;
      const carry = previous.start > start && NO_LINE_END.test(text.slice(previous.start, previous.end));
      const at = carry ? previous.start : token.start;
      finish(at, at);
      width = widthOf(at, token.end);
    } else {
      width += size;
    }
  });
  if (text.slice(start).trim()) finish(text.length, text.length);
  return lines;
}

/** 字下げを保ち、長い行は文字の途中でも折り返す。 */
export function wrapCode(line: string, maxWidth: number, fontSize: number): string[] {
  const lines = [''];
  let width = 0;
  for (const char of line.replace(/\t/g, '  ').trimEnd()) {
    const size = measureRun(char, { code: true }, fontSize);
    if (width + size > maxWidth) {
      lines.push('');
      width = 0;
    }
    lines[lines.length - 1] += char;
    width += size;
  }
  return lines;
}

export function wrap(text: string, maxWidth: number, fontSize: number): string[] {
  return wrapRuns([{ text }], maxWidth, fontSize).map((line) => line.map((run) => run.text).join(''));
}
