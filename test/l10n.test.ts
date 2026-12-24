import { globSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { LABELS } from '../src/core';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const json = (path: string) => JSON.parse(read(path)) as Record<string, string>;
const placeholders = (text: string) => [...new Set(text.match(/\{\d+\}/g))].sort();
const JAPANESE = /[\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Han}]/u;

/** コメントを除いた、ソースの中の文字列。 */
function literals(path: string): string[] {
  const code = read(path).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '');
  return [...code.matchAll(/'((?:[^'\\\n]|\\.)*)'/g)].map(([, text]) => text!.replace(/\\(.)/g, '$1'));
}

/** 翻訳する文。関数に直接渡すものと、文として書かれた定数がある。 */
function messages(path: string): string[] {
  const code = read(path);
  const direct = [...code.matchAll(/(?:\bt|\bhtml|EditError)\(\s*'((?:[^'\\\n]|\\.)*)'/g)].map(([, text]) => text!);
  const sentences = /core\/(?:edit|check)|media\/preview/.test(path) ? literals(path).filter((text) => /^["A-Z].* .*(?:\.|\{\d\})$/.test(text)) : [];
  return [...direct, ...sentences];
}

const root = new URL('..', import.meta.url);
const core = ['src/core/edit.ts', 'src/core/check.ts'];
const files = [...core, ...globSync(['src/extension/*.ts', 'media/*.js'], { cwd: root }).map((path) => path.replace(/\\/g, '/'))];

it('画面に出す文に、過不足なく日本語訳がある', () => {
  const bundle = json('l10n/bundle.l10n.ja.json');
  expect(new Set(files.flatMap(messages))).toEqual(new Set(Object.keys(bundle)));
  for (const [message, translation] of Object.entries(bundle)) expect(placeholders(translation), message).toEqual(placeholders(message));
});

it('ソースの画面の文は英語で書き、日本語は翻訳に分ける', () => {
  for (const path of [...files, 'src/cli/check.ts', 'package.json']) expect(literals(path).filter((text) => JAPANESE.test(text)), path).toEqual([]);
  expect(read('package.json')).not.toMatch(JAPANESE);
});

it('コマンドの名前などに、英語と日本語の両方がある', () => {
  const used = [...read('package.json').matchAll(/"%([\w.]+)%"/g)].map(([, key]) => key!);
  for (const path of ['package.nls.json', 'package.nls.ja.json']) expect(new Set(Object.keys(json(path))), path).toEqual(new Set(used));
  for (const key of ['panels', 'fields', 'notices'] as const) expect(Object.keys(LABELS.ja[key])).toEqual(Object.keys(LABELS.en[key]));
});
