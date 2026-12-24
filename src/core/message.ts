/**
 * 利用者に見せる文。中核はVS Codeの翻訳の仕組みを使えないため、英語の文と埋め込む値を分けて持ち、
 * 表示する側がtemplateを鍵にして翻訳する。
 */
export interface Message {
  /** 英語の文。`{0}`、`{1}`…をargsの値で置き換える。 */
  template: string;
  args: (string | number)[];
}

export function format({ template, args }: Message): string {
  return template.replace(/\{(\d+)\}/g, (_, index: string) => String(args[Number(index)]));
}
