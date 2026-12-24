import { readFileSync, readdirSync } from 'node:fs';

/** ライセンスの全文がパッケージに入っていないもの。Readmeとpackage.jsonの表示から補う。 */
const MISSING = {
  format: `(The MIT License)

Copyright 2010 - 2014 Sami Samhuri <sami@samhuri.net>

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`,
};

/** 1つのファイルにまとめたライブラリの、ライセンスの一覧。同じ文面はまとめる。 */
export function noticesFor(metafile) {
  const folders = new Set(
    Object.keys(metafile.inputs).flatMap((path) => path.match(/^.*node_modules\/(?:@[^/]+\/)?[^/]+/)?.[0] ?? []),
  );
  const groups = new Map();
  for (const folder of [...folders].sort()) {
    const { name, version } = JSON.parse(readFileSync(`${folder}/package.json`, 'utf8'));
    const file = readdirSync(folder).find((entry) => /^licen[cs]e(\.|$)/i.test(entry));
    const text = file ? readFileSync(`${folder}/${file}`, 'utf8').replace(/\r\n/g, '\n').trim() : MISSING[name];
    if (!text) throw new Error(`No license text found for ${name}. Add it to licenses.mjs.`);
    groups.set(text, [...(groups.get(text) ?? []), `${name} ${version}`]);
  }
  const line = '-'.repeat(72);
  return `This file lists the third-party software bundled here, with its licenses.\n${[...groups]
    .map(([text, names]) => `\n${line}\n\n${names.join('\n')}\n\n${text}\n`)
    .join('')}`;
}
