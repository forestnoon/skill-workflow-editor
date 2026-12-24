import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkSkill, findMissing, parseGuide, parseSkill, renderSvg } from '../src/core';
import { layoutSkill } from '../src/core/layout';
import type { Block, Run } from '../src/core/model';
import { measure, wrap, wrapCode, wrapRuns } from '../src/core/text';

const FRONTMATTER = '---\nname: sample\ndescription: テスト用\n---\n\n';
const skill = (body: string) => parseSkill(FRONTMATTER + body);
const textOf = (runs: Run[]) => runs.map((run) => run.text).join('');
/** 中身を、記号と字下げの付いた文字列で表す。 */
const plain = (blocks: Block[]) =>
  blocks.map((block) => {
    if (block.kind === 'code') return `${'  '.repeat(block.depth)}[${block.lines.join('/')}]`;
    const indent = '  '.repeat(block.depth - (block.marker ? 1 : 0));
    return `${indent}${block.marker ? `${block.marker} ` : ''}${textOf(block.runs)}`;
  });
const edges = (body: string) => skill(body).edges.map(({ from, to, label }) => [from, to, label]);
const codes = (source: string) => checkSkill(parseSkill(source)).map((problem) => problem.code);

const exampleIn = (file: string) =>
  /````markdown\n([\s\S]*?)\n````/.exec(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n'))![1]!;
const example = exampleIn('SPEC.ja.md');
const fixture = readFileSync(new URL('./fixtures/expense-approval/SKILL.md', import.meta.url), 'utf8');

describe('仕様書の例', () => {
  it('仕様に書いた通りの流れになり、問題も報告されない', () => {
    const doc = parseSkill(example);
    expect(doc.title).toBe('経費申請の処理');
    expect(doc.edges.map(({ from, to, label }) => ({ from, to, label }))).toEqual([
      { from: '申請書を読み取る', to: '内容を確認する', label: '' },
      { from: '内容を確認する', to: '差し戻す', label: '不備がある' },
      { from: '内容を確認する', to: '上長承認を依頼する', label: '不備がなく、10万円以上' },
      { from: '内容を確認する', to: '台帳に登録する', label: '不備がなく、10万円未満' },
      { from: '上長承認を依頼する', to: '台帳に登録する', label: '承認された' },
      { from: '上長承認を依頼する', to: '差し戻す', label: '却下された' },
      { from: '台帳に登録する', to: 'end', label: '登録が完了した' },
      { from: '差し戻す', to: '申請書を読み取る', label: '再提出された' },
      { from: '差し戻す', to: 'end', label: '取り下げられた' },
    ]);
    expect(doc.reserved.map((section) => section.name)).toEqual(['overview', 'notes', 'examples', 'references']);
    expect(doc.steps[1]!.references.map((reference) => reference.path)).toEqual(['references/policy.md']);
    expect(doc.steps.filter((step) => step.asks.length).map((step) => step.title)).toEqual(['台帳に登録する']);
    expect(checkSkill(doc)).toEqual([]);
  });

  it('英語版の例も、同じ形の流れになる', () => {
    const shape = (source: string) => {
      const doc = parseSkill(source);
      const order = (id: string) => doc.steps.findIndex((step) => step.id === id);
      expect(checkSkill(doc)).toEqual([]);
      return doc.edges.map(({ from, to, label }) => [order(from), order(to), Boolean(label)]);
    };
    expect(shape(exampleIn('SPEC.md'))).toEqual(shape(example));
  });

  it('動作確認用のファイルと一致する', () => {
    expect(fixture.replace(/\r\n/g, '\n').trimEnd()).toBe(example.trimEnd());
  });
});

describe('コネクタ', () => {
  it('リンクがなければ、どこにもつながらない', () => {
    expect(edges('## A\n\n## B\n')).toEqual([]);
  });

  it('矢印の前の文章を条件として読む', () => {
    expect(edges('## A\n\n- **不備**がある → [B](#b)\n- [規程](a.md)に合う->[戻る](#a)\n- → [End](#end)\n\n## B\n')).toEqual([
      ['a', 'b', '不備がある'],
      ['a', 'a', '規程に合う'],
      ['a', 'end', ''],
    ]);
  });

  it('1つの段落に並べた条件も、リンクと行ごとに分けて読む', () => {
    expect(edges('## A\n説明する。\n急ぎ → [B](#b)、それ以外 → [End](#end)。\n\n## B\n')).toEqual([
      ['a', 'b', '急ぎ'],
      ['a', 'end', 'それ以外'],
    ]);
  });

  it('予約見出しやH3へのリンクはコネクタにしない', () => {
    expect(edges('## A\n[注意](#notes) [詳細](#c)\n\n## B\n### C\n\n## Notes\n[A](#a)\n')).toEqual([]);
  });

  it('コードブロック内の見出しとリンクは無視する', () => {
    expect(edges('## A\n```md\n## X\n[x](#x)\n```\n')).toEqual([]);
  });

  it('アンカーをGitHubと同じ規則で解決する', () => {
    expect(edges('## 1. Check it!\n[次](#送る確認)\n\n## 送る（確認）\n[戻る](#1-check-it)\n')).toEqual([
      ['1-check-it', '送る確認', '次'],
      ['送る確認', '1-check-it', '戻る'],
    ]);
    expect(edges('## A\n[次](#%E9%80%81%E3%82%8B)\n\n## 送る\n')[0]).toEqual(['a', '送る', '次']);
  });

  it('参照形式のリンクとCRLFを扱える', () => {
    expect(edges('## A\r\n[次][x]\r\n\r\n## B\r\n\r\n[x]: #end\r\n')).toEqual([['a', 'end', '次']]);
  });
});

describe('カードの説明文', () => {
  it.each([
    ['本文', '本文\n\n- 項目\n', ['本文']],
    ['番号付きリストから始まる', '1. 開く\n2. 調べる\n   - 詳細\n\n補足\n', ['1. 開く', '2. 調べる']],
    ['資料のリストと参照の後に本文がある', '- [a](a.md)\n\nRead: [b](b.md)\n\n本文\n', ['本文']],
    ['進み先だけ', '- [B](#b)\n- 急ぎ → [B](#b)\n', []],
    ['H3から始まる', '### 準備\n\n本文\n', []],
  ])('%s', (_, body, expected) => {
    expect(plain(skill(`## A\n\n${body}\n## B\n`).steps[0]!.summary)).toEqual(expected);
  });
});

describe('元のSkillとの比較', () => {
  it('書き直した文章から消えた、コードとリンクを見つける', () => {
    const original = `${FRONTMATTER}## A\n\n\`npm test\`と\`残る\`を実行し、[規程](a.md)と[資料](./b.md)を読む。\n\n\`\`\`sh\nrun one\nrun two\n\`\`\`\n`;
    const rewritten = `${FRONTMATTER}## A\n\n\`残る\`、[b](b.md)\n\n\`\`\`sh\n  run one\n\`\`\`\n`;
    expect(findMissing(original, rewritten)).toEqual([
      { kind: 'code', text: 'npm test', line: 7 },
      { kind: 'link', text: 'a.md', line: 7 },
      { kind: 'code', text: 'run two', line: 9 },
    ]);
    expect(findMissing(original, original)).toEqual([]);
    expect(findMissing(original, original.replace('テスト用', '別')).map(({ kind }) => kind)).toEqual(['frontmatter']);
    const licensed = original.replace('---\n\n', 'license: MIT\n---\n\n');
    expect(findMissing(licensed, original)).toEqual([{ kind: 'frontmatter', text: 'license', line: 0 }]);
  });
});

it('予約見出しの入れ子の項目を、親とつなげずに分ける', () => {
  const { reserved } = skill('## Notes\n\n- 規約:\n  - 名前\n  - 形式\n    - 例\n- `x`を\n  使う\n');
  expect(reserved[0]!.items).toEqual([
    { text: '規約:', kind: 'item' },
    { text: '名前', kind: 'nested' },
    { text: '形式', kind: 'nested' },
    { text: '例', kind: 'nested' },
    { text: 'xを使う', kind: 'item' },
  ]);
});

it('予約見出しの中の小見出しを、項目と区別する', () => {
  const kinds = (body: string) => skill(`## Notes\n\n${body}\n`).reserved[0]!.items.map(({ text, kind }) => `${kind} ${text}`);
  expect(kinds('**口調：**\n- 簡潔に\n\n### 資料\n\n最初に読むもの:\n\n1. 規程')).toEqual([
    'heading 口調：',
    'item 簡潔に',
    'heading 資料',
    'heading 最初に読むもの:',
    'item 規程',
  ]);
  expect(kinds('**必ず**確認する\n\n次のとおり：\n\n入力：A\n結果：\n\n- 登録')).toEqual([
    'item 必ず確認する',
    'item 次のとおり：',
    'item 入力：A',
    'item 結果：',
    'item 登録',
  ]);
});

it('ステップの中身を、書式を保って取り出す', () => {
  const [step] = skill(
    '## A\n\n<!-- メモ -->\n1. *x*と **`y`**\n   続き\n\n   段落\n   - 子\n2. ```\n   z\n   ```\n\n> 引用\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\nRead: [a](a.md)\n\n#### 小見出し\n\n### B [c](c.md)\n\n#### D\n\nNext:\n\n- [End](#end)\n',
  ).steps;
  expect(plain(step!.content)).toEqual([
    '1. xと y 続き',
    '  段落',
    '  • 子',
    '2. ',
    '  [z]',
    '  引用',
    '[| a | b |/|---|---|/| 1 | 2 |]',
    '小見出し',
  ]);
  expect(step!.content[0]).toMatchObject({ runs: [{ text: 'x', italic: true }, { text: 'と ' }, { text: 'y', bold: true, code: true }, { text: ' 続き' }] });
  expect(step!.details.map(({ title, blocks }) => [textOf(title), plain(blocks)])).toEqual([['B c', ['D']]]);
  const [other] = skill('## A\n\n**必ず**\n確認し  \n次へ\n').steps;
  expect(plain(other!.content)).toEqual(['必ず確認し\n次へ']);
  expect(step!.details[0]!.title[1]).toEqual({ text: 'c', link: true, file: 'c.md' });
});

describe('チェック', () => {
  it.each([
    ['ステップがない', `${FRONTMATTER}## Overview\n`, ['no-steps']],
    ['frontmatterがない', '## A\n[x](#end)\n', ['missing-frontmatter']],
    ['frontmatterが壊れている', '---\nname: "x\n---\n## A\n[x](#end)\n', ['invalid-frontmatter']],
    ['リンク切れ', `${FRONTMATTER}## A\n[x](#none)\n\n## B\n`, ['broken-link']],
    ['ステップの重複', `${FRONTMATTER}## A\n[次](#a-1)\n\n## A\n[x](#end)\n`, ['duplicate-step']],
    ['Endという名前', `${FRONTMATTER}## End\n[x](#end)\n`, ['reserved-end']],
    ['予約見出しの重複', `${FRONTMATTER}## A\n[x](#end)\n\n## Notes\n\n## notes\n`, ['duplicate-reserved']],
    ['たどり着けない', `${FRONTMATTER}## A\n[x](#end)\n\n## B\n`, ['unreachable-step']],
    ['進み先が1つもない', `${FRONTMATTER}## A\n\n## B\n\n## C\n`, ['no-connectors']],
    ['1つのステップに、番号付きの手順がまとまっている', `${FRONTMATTER}## A\n\n1. x\n2. y\n`, ['no-connectors']],
    ['1つのステップに、H3が並んでいる', `${FRONTMATTER}## A\n\n### x\n\n### y\n`, ['no-connectors']],
    ['1つだけのステップの進み先がない', `${FRONTMATTER}## A\n`, ['undecided-step']],
    ['途中で途切れている', `${FRONTMATTER}## A\n[B](#b)\n\n## B\n`, ['undecided-step']],
    ['条件のない分岐', `${FRONTMATTER}## A\n[A](#a) [End](#end)\n`, ['missing-condition']],
    ['終わらない', `${FRONTMATTER}## A\n[B](#b)\n\n## B\n[x](#a)\n`, ['no-path-to-end', 'no-path-to-end']],
    ['確認することが箇条書きになっていない', `${FRONTMATTER}## A\n\nAsk the user: 金額\n\n[x](#end)\n`, ['empty-ask']],
    ['確認することが書かれていない', `${FRONTMATTER}## A\n\nAsk the user:\n\n[x](#end)\n`, ['empty-ask']],
    ['進み先だけが並んでいる', `${FRONTMATTER}## A\n\nAsk the user:\n\n- [x](#end)\n`, ['empty-ask']],
    ['499行', `${FRONTMATTER}## A\n[x](#end)\n${'x\n'.repeat(492)}`, []],
    ['500行', `${FRONTMATTER}## A\n[x](#end)\n${'x\n'.repeat(493)}`, ['too-long']],
  ])('%s', (_, source, expected) => {
    expect(codes(source)).toEqual(expected);
  });

  it.each([
    ['作ったばかり', '# T\n', false],
    ['予約見出しだけ', '# T\n\n## Overview\n\n前提\n', false],
    ['H2を使わずに書かれている', '# T\n\n### x\n\n1. y\n', true],
  ])('H2の外に文章があるか：%s', (_, body, expected) => {
    expect(skill(body).looseText).toBe(expected);
  });

  it('問題の位置を0始まりの行で返す', () => {
    const [problem] = checkSkill(skill('## A\n\n- [x](#none)\n'));
    expect(problem!.range).toEqual({ start: { line: 7, character: 2 }, end: { line: 7, character: 12 } });
  });
});

describe('描画', () => {
  it('Markdown中の文字をエスケープする', () => {
    const svg = renderSvg(skill('# `<script>`\n\n## `<img onerror="x">` & B\n[`</text>`](#end)\n'), { interactive: true });
    expect(svg).not.toMatch(/<script|<img|<\/text><\/tspan>/);
    expect(svg).toContain('aria-label="&lt;img onerror=&quot;x&quot;&gt; &amp; B"');
  });

  it('書き出し用の図には操作用の属性を含めず、毎回同じ内容になる', () => {
    const svg = renderSvg(parseSkill(example));
    expect(svg).not.toMatch(/data-|tabindex|role="button"/);
    expect(renderSvg(parseSkill(example))).toBe(svg);
  });

  it('カードとラベルが互いに重ならず、図の範囲に収まる', () => {
    const { width, height, steps, terminals, edges: paths } = layoutSkill(parseSkill(example));
    const boxes = [...steps, ...terminals, ...paths.flatMap((path) => (path.label ? [path.label] : []))];
    boxes.forEach((a, index) => {
      expect(a.x >= 0 && a.y >= 0 && a.x + a.width <= width && a.y + a.height <= height).toBe(true);
      for (const b of boxes.slice(index + 1)) {
        const apart = a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
        expect(apart).toBe(true);
      }
    });
  });

  it('分岐した先を、書いた順に左から並べる', () => {
    const branches = (order: string[]) =>
      `## 選ぶ\n\n${order.map((name) => `- [${name}の場合](#${name})`).join('\n')}\n\n` +
      ['a', 'b', 'c', 'd', 'e'].map((name) => `## ${name}\n\n- [${name === 'e' ? '選ぶ](#選ぶ' : '終了](#end'})\n`).join('\n');
    for (const order of [['a', 'b', 'c', 'd', 'e'], ['e', 'c', 'a', 'd', 'b']]) {
      const { steps } = layoutSkill(skill(branches(order)));
      const placed = steps.slice(1).toSorted((a, b) => a.x - b.x).map((node) => node.step.id);
      expect(placed).toEqual(order);
    }
  });

  it('経費申請の例でも、書いた順を保ち、線を余計に交差させない', () => {
    const { steps, edges: paths } = layoutSkill(parseSkill(example));
    const x = (id: string) => steps.find((node) => node.step.id === id)!.x;
    expect(x('差し戻す')).toBeLessThan(x('台帳に登録する'));
    const labels = paths.flatMap((path) => (path.label?.lines[0]?.startsWith('不備') ? [path.label] : []));
    expect(labels.toSorted((a, b) => a.x - b.x)).toEqual(labels);
  });

  it('つながっていないステップを、書いた順に縦に並べ、線は引かない', () => {
    const { steps, edges: paths } = layoutSkill(skill('## A\n\n## B\n\n## C\n'));
    expect(paths).toHaveLength(1);
    expect(steps.map((node) => node.x)).toEqual([steps[0]!.x, steps[0]!.x, steps[0]!.x]);
    expect(steps[0]!.y).toBeLessThan(steps[1]!.y);
    expect(steps[1]!.y).toBeLessThan(steps[2]!.y);
    expect(steps.map((node) => node.notice)).toEqual([undefined, undefined, undefined]);
  });

  it('つながりが足りないステップを、カードの上でも知らせる', () => {
    const { steps } = layoutSkill(skill('## A\n[B](#b) [x](#end)\n\n## B\n\n## C\n[End](#end)\n'));
    expect(steps.map((node) => node.notice)).toEqual(['Missing condition', 'Next step not decided', 'Not reachable from the start']);
  });

  it('閉じたカードには最初の段落とH3の名前を、開いたカードにはすべてを表示する', () => {
    const doc = skill('## A\n\n**必ず**`npm test`を[規程](docs/a.csv)どおり実行する。\n\n- 補足\n\n### 準備\n\n```sh\nrun one\n  two\n```\n\n- 済んだ → [B](#b)\n\n## B\n\n一言\n\n[End](#end)\n');
    const texts = (open: string[]) =>
      layoutSkill(doc, new Set(open)).steps.map((node) =>
        node.shapes.flatMap((shape) => (shape.kind === 'text' ? [textOf(shape.runs)] : [`<${shape.kind}>`])),
      );
    const lead = ['A', '必ずnpm testを規程どおり実行す', 'る。'];
    const [closed, simple] = texts([]);
    expect(closed!.join('')).toBe([...lead, '<detail>', '準備', '<file>'].join(''));
    expect(simple).toEqual(['B', '一言']);
    expect(texts(['a'])[0]!.join('')).toBe([...lead, '•', '補足', '<detail>', '準備', '<code>', 'run one', '  two', '<file>'].join(''));
    // 隠れているものがないカードには、開閉ボタンを置かない。
    const svg = renderSvg(doc, { interactive: true, open: new Set(['a', 'b']) });
    expect(svg.match(/data-toggle="[^"]*"/g)).toEqual(['data-toggle="a"']);
    expect(svg).toContain('>Close<');
    expect(renderSvg(doc, { interactive: true })).toContain('>Details<');
    expect(renderSvg(doc)).not.toContain('>Details<');
    // 書き出した図では、省いたカードに印を付け、すべて開いたときは省かない。
    expect(renderSvg(doc).match(/>…</g)).toHaveLength(1);
    const full = renderSvg(doc, { open: 'all' });
    expect(full).not.toMatch(/>…<|data-/);
    for (const text of ['補足', 'run one']) {
      expect(full).toContain(text.replace(' ', '\u00a0'));
      expect(renderSvg(doc)).not.toContain(text.replace(' ', '\u00a0'));
    }
    expect(svg.match(/data-file="[^"]*"/g)).toEqual(['data-file="docs/a.csv"', 'data-file="docs/a.csv"']);
    expect(svg).toMatch(/font-weight="600"[^>]*>必ず</);
    expect(svg).toContain('>\u00a0\u00a0two<');
  });

  it('すべて開いても、カードとラベルが重ならない', () => {
    const doc = parseSkill(example);
    const { steps, edges: paths } = layoutSkill(doc, new Set(doc.steps.map((step) => step.id)));
    const boxes = [...steps, ...paths.flatMap((path) => (path.label ? [path.label] : []))];
    boxes.forEach((a, index) => {
      for (const b of boxes.slice(index + 1)) {
        expect(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y).toBe(true);
      }
    });
  });

  it('資料は5件まで並べ、長いパスはファイル名を残す', () => {
    const files = (count: number) => Array.from({ length: count }, (_, index) => `- [f${index}](f${index}.py)`).join('\n');
    const references = (body: string, open = false) =>
      layoutSkill(skill(`## A\n\n${body}\n`), new Set(open ? ['a'] : [])).steps[0]!.shapes.flatMap((shape) =>
        shape.kind === 'file' ? [shape.label] : shape.kind === 'text' && textOf(shape.runs).endsWith('more') ? [textOf(shape.runs)] : [],
      );
    expect(references(files(5))).toEqual(['f0', 'f1', 'f2', 'f3', 'f4']);
    expect(references(files(6))).toEqual(['f0', 'f1', 'f2', 'f3', '2 more']);
    expect(references(files(6), true)).toEqual(['f0', 'f1', 'f2', 'f3', 'f4', 'f5']);
    const path = 'references/very/long/folder/name/policy.pdf';
    expect(references(`[${path}](${path}) [規程](a.pdf) [同じ](./a.pdf)`)).toEqual(['…/policy.pdf', '規程']);
  });

  it('注意事項は、小見出しを件数に数えず、項目のない小見出しで終わらせない', () => {
    const lines = (...counts: number[]) =>
      layoutSkill(
        skill(`## Notes\n\n${counts.map((count, group) => `**G${group}:**\n${'- x\n'.repeat(count)}`).join('\n')}`),
      ).panels[0]!.lines.map((line) => (line.heading ? `[${line.text}]` : (line.bullet ? '• ' : '') + line.text));
    expect(lines(3, 3)).toEqual(['[G0:]', '• x', '• x', '• x', '[G1:]', '• x', '• x', '• x']);
    expect(lines(5, 2)).toEqual(['[G0:]', '• x', '• x', '• x', '• x', '• x', '2 more']);
    const doc = skill(`## Notes\n\n${'- x\n'.repeat(7)}`);
    expect(layoutSkill(doc, new Set(['#notes'])).panels[0]!.lines).toHaveLength(7);
  });

  it('frontmatterの項目を、先頭の枠に省かず並べる', () => {
    const summary = (matter: string) => layoutSkill(parseSkill(`---\n${matter}\n---\n\n# T\n\n## Overview\n\n- x\n\n## A\n`));
    const description = '申請書を確認し、承認を得てから登録する。'.repeat(20);
    const { summary: box, panels, steps } = summary(`name: a\ndescription: ${description}\nmetadata:\n  author: x\n  team: y\nmodel: opus\nlicense:`);
    expect(box!.rows.map(({ label }) => label.join(''))).toEqual(['Name', 'Description', 'Metadata', 'model']);
    expect(box!.rows[1]!.value.join('')).toBe(description);
    expect(box!.rows[2]!.value).toEqual(['author: x', 'team: y']);
    for (const line of box!.rows[1]!.value) expect(box!.valueX + measure(line, 12)).toBeLessThanOrEqual(box!.x + box!.width);
    expect(box!.y + box!.height).toBeLessThan(panels[0]!.y);
    expect(panels[0]!.y + panels[0]!.height).toBeLessThan(steps[0]!.y);
    expect(layoutSkill(parseSkill('# T\n\n## A\n')).summary).toBeUndefined();
    expect(summary('name: [').summary).toBeUndefined();
  });

  it('図の文言は、本文が日本語でも英語にする', () => {
    const svg = renderSvg(skill('# 公開\n\n## 作る\n\n実行する。\n\n- [End](#end)\n'));
    for (const label of ['Basics', 'Name', 'Start', 'End']) expect(svg).toContain(`>${label}<`);
    expect(svg).not.toContain('>終了<');
  });

  it('自分自身へ戻る線は、カードの右辺から出て右辺へ戻る', () => {
    const { steps, edges: paths } = layoutSkill(skill('## A\n[もう一度](#a)\n[End](#end)\n'));
    const card = steps[0]!;
    const { points, label, back } = paths[1]!;
    expect(back).toBe(true);
    expect(points.at(0)!.x).toBeCloseTo(card.x + card.width);
    expect(points.at(-1)!.x).toBeCloseTo(card.x + card.width);
    expect(label!.x).toBeGreaterThanOrEqual(card.x + card.width);
  });

  it.each(['', '# 見出しだけ', '## A\n[自分へ](#a)\n[End](#end)', '## A\n[x](#none)'])('書きかけでも描画できる：%j', (source) => {
    const svg = renderSvg(parseSkill(source));
    expect(svg).toMatch(/^<svg [\s\S]*<\/svg>$/);
    expect(svg).not.toMatch(/NaN|Infinity|undefined/);
  });
});

describe('参照しているMarkdownの資料', () => {
  const body = '## A\n\n選ぶ。\n\nRead:\n\n- Python → [Python版](docs/py.md)\n- TypeScript -> [TS版](docs/ts.md)\n\nNext:\n\n- [B](#b)\n\n## B\n\n[Python版](./docs/py.md)のとおりに書く。\n\nNext:\n\n- [End](#end)\n';
  const sections = (count: number) => Array.from({ length: count }, (_, index) => `## 節${index + 1}\n`).join('\n');
  const guides = new Map([
    ['docs/py.md', parseGuide(`---\ndescription: Pythonでの書き方\n---\n\n# Pythonの手引き\n\n本文\n\n${sections(12)}`)],
    ['docs/ts.md', undefined],
  ]);

  /** 図と同じように、隣り合う点の中点を通る曲線にしたときの、線の上の点。 */
  const rounded = (points: { x: number; y: number }[]) => {
    const middle = (a: { x: number; y: number }, b: { x: number; y: number }, t = 0.5) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    return points.slice(1).flatMap((point, index) => {
      const next = points[index + 2];
      const from = index ? middle(points[index]!, point) : points[0]!;
      const to = next ? middle(point, next) : point;
      return Array.from({ length: 21 }, (_, at) => (next ? middle(middle(from, point, at / 20), middle(point, to, at / 20), at / 20) : middle(from, to, at / 20)));
    });
  };

  it('題名、概要、見出しを取り出す', () => {
    expect(guides.get('docs/py.md')).toMatchObject({ title: 'Pythonの手引き', description: 'Pythonでの書き方' });
    expect(parseGuide('# T\n\n> 最初の\n> 文章。\n\n## a\n\n```\n# b\n```\n\n### c\n\n# d\n')).toEqual({
      title: 'T',
      description: '最初の文章。',
      sections: [
        { title: 'a', start: { line: 5, character: 0 } },
        { title: 'd', start: { line: 13, character: 0 } },
      ],
    });
    // 冒頭が文章でなければ、概要は推測しない。H2がなければ、一番大きな見出しを使う。
    expect(parseGuide('## a\n\n- x\n\n文章\n').description).toBeUndefined();
    expect(parseGuide('次を確認する：\n\n- x\n').description).toBeUndefined();
    expect(parseGuide('# T\n\n### a\n\n#### b\n').sections.map(({ title }) => title)).toEqual(['a']);
    expect(parseGuide('')).toEqual({ title: undefined, description: undefined, sections: [] });
  });

  it('矢印の前の文章を、読む条件として扱い、進み先の線にはしない', () => {
    const doc = skill(body);
    expect(doc.steps[0]!.references.map(({ path, condition }) => [path, condition])).toEqual([
      ['docs/py.md', 'Python'],
      ['docs/ts.md', 'TypeScript'],
    ]);
    expect(doc.edges.map(({ from, to, label }) => [from, to, label])).toEqual([['a', 'b', ''], ['b', 'end', '']]);
    expect(checkSkill(doc)).toEqual([]);
    // 条件と資料は横に表示するため、カードの中では繰り返さない。
    expect(plain(doc.steps[0]!.content)).toEqual(['選ぶ。']);
  });

  it('1行に並べた条件と資料も、組ごとに分けて読む', () => {
    const [step] = skill('## A\n\nx → [X](x.md)、y → [Y](y.md)\n\n[規程](p.md)に合う → [A](#a)\n').steps;
    expect(step!.references.map(({ path, condition }) => [path, condition])).toEqual([['x.md', 'x'], ['y.md', 'y'], ['p.md', undefined]]);
    expect(edges('## A\n\n[規程](p.md)に合う → [A](#a)\n')).toEqual([['a', 'a', '規程に合う']]);
  });

  it('進み先に書いたファイルを、注意とカードの上で知らせる', () => {
    const doc = skill('## A\n\nNext:\n\n- Python → [手引き](docs/py.md)\n- それ以外 → [End](#end)\n');
    expect(checkSkill(doc)).toMatchObject([{ code: 'file-as-next', severity: 'info', range: { start: { line: 9 } } }]);
    expect(layoutSkill(doc).steps[0]!.notice).toBe('A file is not a next step');
  });

  it('資料、条件、ステップ、線が互いに重ならない', () => {
    const many = (name: string) => `Ask the user:\n\n- ${name}を進める前に、この内容で進めてよいか確認する。長い文でも、カードの中で折り返す。\n- 金額\n\nRead:\n\n- ${name}の条件 → [x](docs/py.md)\n- とても長い条件を書いた場合でも読めるようにする必要がある → [y](docs/ts.md)\n`;
    const step = (name: string, next: string) => `## ${name}\n\n${many(name)}\nNext:\n\n${next}\n`;
    const bodies = [
      body,
      // 横に3つ並ぶステップが、それぞれ資料を持つ。
      [step('A', '- 1 → [B](#b)\n- 2 → [C](#c)\n- 3 → [D](#d)'), step('B', '- [E](#e)'), step('C', '- [E](#e)'), step('D', '- 戻る → [A](#a)\n- 進む → [E](#e)'), step('E', '- もう一度 → [E](#e)\n- 済んだ → [End](#end)')].join('\n'),
    ];
    for (const text of bodies) {
      for (const open of [new Set<string>(), 'all'] as const) {
        const { width, height, steps, terminals, edges: paths, guides: files, asks } = layoutSkill(skill(text), open, guides);
        const nodes = [...files, ...asks];
        const labels = [...paths, ...nodes].flatMap(({ label }) => (label ? [label] : []));
        const boxes = [...steps, ...terminals, ...nodes, ...labels];
        boxes.forEach((a, index) => {
          expect(a.x >= 0 && a.y >= 0 && a.x + a.width <= width && a.y + a.height <= height).toBe(true);
          for (const b of boxes.slice(index + 1)) {
            expect(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y).toBe(true);
          }
        });
        // 角を丸めた後の、実際に描く線で確かめる。
        const covers = ({ x, y, width: w, height: h }: { x: number; y: number; width: number; height: number }, point: { x: number; y: number }) =>
          point.x > x && point.x < x + w && point.y > y && point.y < y + h;
        for (const { points, label } of paths) {
          for (const point of rounded(points)) expect([...nodes, ...labels].some((box) => box !== label && nodes.some((node) => node === box || node.label === box) && covers(box, point))).toBe(false);
        }
        for (const end of [paths.map(({ points }) => points[0]!), paths.map(({ points }) => points.at(-1)!)]) {
          expect(new Set(end.map(({ x, y }) => `${Math.round(x)},${Math.round(y)}`)).size).toBe(end.length);
        }
      }
    }
  });

  it('線は、資料のために広げた場所ではなく、カードの辺につなぐ', () => {
    const { steps, edges: paths, guides: nodes } = layoutSkill(skill(body), 'all', guides);
    expect(nodes[0]!.height).toBeGreaterThan(steps[0]!.height);
    const [start, next] = paths;
    expect(start!.points.at(-1)!.y).toBeCloseTo(steps[0]!.y);
    expect(next!.points[0]!.y).toBeCloseTo(steps[0]!.y + steps[0]!.height);
    expect(next!.points.at(-1)!.y).toBeCloseTo(steps[1]!.y);
  });

  it('閉じていても題名と概要を見せ、同じ資料は最初の1回だけ開く', () => {
    const doc = skill(body);
    const closed = renderSvg(doc, { guides });
    for (const text of ['Pythonの手引き', 'Pythonでの書き方', 'py.md', '12 sections', 'Shown earlier', 'TS版', 'File not found', '>Python<', '>TypeScript<']) expect(closed).toContain(text);
    expect(closed.match(/Pythonでの書き方/g)).toHaveLength(1);
    expect(closed).not.toMatch(/節1<|data-/);
    expect(renderSvg(doc, { guides, open: 'all' }).match(/節12</g)).toHaveLength(1);
    // 読み込んでいない資料は、ないとは決めつけない。
    expect(renderSvg(doc)).not.toContain('File not found');
  });

  it('プレビューでは、資料ごとに開閉でき、見出しの行を開ける', () => {
    const svg = renderSvg(skill(body), { guides, interactive: true, open: new Set(['@a/docs/py.md']) });
    expect(svg.match(/data-toggle="[^"]*"/g)).toEqual(['data-toggle="@a/docs/py.md"', 'data-toggle="@b/docs/py.md"']);
    expect(svg.match(/data-repeated/g)).toHaveLength(1);
    expect(svg).toContain('data-file="docs/py.md" data-line="8"');
    expect(svg.match(/節12</g)).toHaveLength(1);
  });
});

describe('ユーザーに確認すること', () => {
  const body = '## A\n\n登録する。\n\nAsk the user:\n\n- `x`が<不明>なとき、正しい値\n- 登録してよいか\n\nNext:\n\n- [End](#end)\n';

  it('ステップの横のカードに並べ、ステップのカードには重ねて出さない', () => {
    const doc = skill(body);
    expect(doc.steps[0]!.content).toHaveLength(1);
    expect(doc.steps[0]!.asks).toHaveLength(2);
    const { asks, steps } = layoutSkill(doc);
    expect(asks).toHaveLength(1);
    expect(asks[0]!.x).toBeGreaterThan(steps[0]!.x + steps[0]!.width);
    const svg = renderSvg(doc);
    expect(svg.match(/登録してよいか/g)).toHaveLength(1);
    expect(svg).toContain('>Ask the user<');
    expect(svg).toContain('&lt;不明&gt;');
    expect(renderSvg(skill('## A\n\n- [End](#end)\n'))).not.toContain('Ask the user');
  });

  it('プレビューでは、押すとそのステップを選べる', () => {
    expect(renderSvg(skill(body), { interactive: true }).match(/class="step" data-id="a"/g)).toHaveLength(2);
    expect(renderSvg(skill(body))).not.toContain('data-id');
  });

  it('H3の中や途中に書いても読み取り、続けて書かれた進み先は含めない', () => {
    const doc = skill('## A\n\nask the user：\n\n1. 一つ目\n\n### 詳細\n\nAsk the user:\n\n- 二つ目\n- 済んだ → [End](#end)\n');
    expect(doc.steps[0]!.asks.map((block) => block.kind === 'text' && block.runs.map(({ text }) => text).join(''))).toEqual(['一つ目', '二つ目']);
    expect(doc.edges).toMatchObject([{ to: 'end', label: '済んだ' }]);
    expect(checkSkill(doc)).toEqual([]);
  });
});

describe('折り返し', () => {
  it('幅に収め、文字を省かない', () => {
    const text = '申請書の内容を確認してからmcp_server_with_a_long_nameを（台帳）に登録する';
    const lines = wrap(text, 72, 12);
    expect(lines.join('')).toBe(text);
    for (const line of lines) expect(measure(line, 12)).toBeLessThanOrEqual(72);
  });

  it('書式が変わっても、単語の途中では折り返さず、書式を保つ', () => {
    const lines = wrapRuns([{ text: 'say ' }, { text: 'hello', bold: true }, { text: ', world\nend' }], 45, 12);
    expect(lines.map(textOf)).toEqual(['say', 'hello,', 'world', 'end']);
    expect(lines[1]).toEqual([{ text: 'hello', bold: true }, { text: ',' }]);
  });

  it('コードは字下げを保ち、長い行だけを折り返す', () => {
    expect(wrapCode('  if (x) {', 200, 12)).toEqual(['  if (x) {']);
    expect(wrapCode('abcdef', 22, 12)).toEqual(['abc', 'def']);
    expect(wrapCode('', 22, 12)).toEqual(['']);
  });

  it('英単語の途中や句読点の前では折り返さない', () => {
    expect(wrap('hello world', 40, 12)).toEqual(['hello', 'world']);
    expect(wrap('see docs/guide/readme.md', 50, 12)).toEqual(['see', 'docs/', 'guide/', 'readme.', 'md']);
    expect(wrap('npx @scope/package@latest', 100, 12)).toEqual(['npx @scope/', 'package@latest']);
    expect(wrap('確認する。次へ', 48, 12)).toEqual(['確認する。', '次へ']);
  });
});
