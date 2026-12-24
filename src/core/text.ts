/**
 * CIなど画面のない環境でも同じ図を作れるよう、文字幅はフォントを使わずに見積もる。
 * 実際の描画がはみ出さないよう、やや広めの値にしている。
 */
export function measure(text: string, fontSize: number): number {
  let em = 0;
  for (const char of text) {
    if (!/[\x20-\x7e\uff61-\uff9f]/.test(char)) em += 1;
    else if (/[MW@%mw]/.test(char)) em += 0.92;
    else if (/[A-Z]/.test(char)) em += 0.7;
    else if (/[ iljt.,:;'|!()[\]]/.test(char)) em += 0.36;
    else em += 0.58;
  }
  return em * fontSize;
}

const NO_LINE_START = /^[、。，．・：；？！）」』】〉》〕ーぁぃぅぇぉっゃゅょァィゥェォッャュョ]$/;

export function wrap(text: string, maxWidth: number, fontSize: number, maxLines: number): string[] {
  // 英単語は途中で切らず、日本語は1文字ずつ折り返せるようにする。
  const tokens = (text.match(/[\x21-\x7e]+|\s+|[^\x21-\x7e\s]/gu) ?? []).flatMap((token) =>
    measure(token, fontSize) > maxWidth ? [...token] : [token],
  );

  const lines: string[] = [];
  let line = '';
  for (const token of tokens) {
    if (line && !NO_LINE_START.test(token) && measure((line + token).trimEnd(), fontSize) > maxWidth) {
      lines.push(line.trimEnd());
      line = token.trimStart();
    } else {
      line += token;
    }
  }
  if (line.trim()) lines.push(line.trimEnd());

  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  const last = [...kept[maxLines - 1]!];
  while (last.length && measure(`${last.join('')}…`, fontSize) > maxWidth) last.pop();
  kept[maxLines - 1] = `${last.join('')}…`;
  return kept;
}
