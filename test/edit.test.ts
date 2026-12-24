import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  EditError,
  addConnector,
  addField,
  addReference,
  addStep,
  applyTextEdit as apply,
  checkSkill,
  connectInOrder,
  countOrphanedLinks,
  parseSkill,
  readForm,
  removeConnector,
  removeStep,
  renameStep,
  setAsks,
  setField,
  setFrontmatter,
  setSection,
  setStepContent,
  setTitle,
  unusedStepTitle,
  updateConnector,
} from '../src/core';

const HEAD = '---\nname: sample\ndescription: テスト用\n---\n\n';
const example = readFileSync(new URL('./fixtures/expense-approval/SKILL.md', import.meta.url), 'utf8').replace(/\r\n/g, '\n');

const edges = (source: string) => parseSkill(source).edges.map(({ from, to, label }) => [from, to, label]);

describe('ステップの追加', () => {
  it('どこにもつながず、見出しだけを加える', () => {
    const source = '## A\n\n- [End](#end)\n\n## B\n';
    expect(apply(source, addStep(source, { after: 'a', title: '新規' }))).toBe('## A\n\n- [End](#end)\n\n## 新規\n\n## B\n');
  });

  it.each([
    ['空のファイル', '', '## 新規\n'],
    ['frontmatterだけ', HEAD, `${HEAD.trimEnd()}\n\n## 新規\n\n`],
    ['H1だけで末尾の改行なし', '# T', '# T\n\n## 新規\n'],
    ['Overviewがある', '## Overview\n\n前提\n\n## Notes\n', '## Overview\n\n前提\n\n## 新規\n\n## Notes\n'],
    ['Notesだけがある', '## Notes\n', '## 新規\n\n## Notes\n'],
    ['ステップがある', '## Overview\n\n## A\n', '## Overview\n\n## 新規\n\n## A\n'],
  ])('先頭に追加：%s', (_, source, expected) => {
    expect(apply(source, addStep(source, { title: '新規' }))).toBe(expected);
  });

  it('空行なしで次の見出しが続いていても、空行を補う', () => {
    expect(apply('## A\n本文\n## B', addStep('## A\n本文\n## B', { after: 'a', title: 'N' }))).toBe('## A\n本文\n\n## N\n\n## B');
  });

  it('CRLFを保つ', () => {
    const source = '## A\r\n\r\n## B\r\n';
    expect(apply(source, addStep(source, { after: 'a', title: 'N' }))).toBe('## A\r\n\r\n## N\r\n\r\n## B\r\n');
  });

  it.each(['load_data を実行', '*重要* な確認', 'C #', '[下書き] を送る', '`x`', '<b>太字</b>', 'A & B &amp; C'])('記号を含む名前を保つ：%s', (title) => {
    expect(parseSkill(apply('## A\n', addStep('## A\n', { after: 'a', title }))).steps[1]!.title).toBe(title);
  });

  it('使えない名前を理由付きで断る', () => {
    const source = '## A\n\n### 詳細\n';
    for (const title of ['', '  ', 'Notes', 'End', 'end!', 'a', '詳細', '！？', 'x\ny']) {
      expect(() => addStep(source, { title }), title).toThrow(EditError);
    }
    expect(() => addStep(source, { title: 'B' })).not.toThrow();
  });

  it('閉じていないコードブロックの中には書き込まない', () => {
    expect(() => addStep('## A\n\n```\ncode\n', { after: 'a', title: 'N' })).toThrow(EditError);
  });
});

describe('進み先の追加', () => {
  const add = (source: string, to: string) => apply(source, addConnector(source, { from: 'a', to }));

  it('行き先の名前を文言にしたリンクを、本文の後に加える', () => {
    expect(add('## A\n\n本文\n\n## B\n', 'b')).toBe('## A\n\n本文\n\nNext:\n\n- [B](#b)\n\n## B\n');
    expect(add('## A\n', 'end')).toBe('## A\n\nNext:\n\n- [End](#end)\n');
    expect(add('## A\n\n確認する\n\nNext:\n', 'end')).toBe('## A\n\n確認する\n\nNext:\n\n- [End](#end)\n');
  });

  it('既存のリストに、同じ書き方で続ける', () => {
    expect(add('## A\n\nNext:\n\n  * [x](#b)\n\n## B\n', 'end')).toBe('## A\n\nNext:\n\n  * [x](#b)\n  * [End](#end)\n\n## B\n');
  });

  it('既存の進み先の前に「Next:」の行がなければ、一緒に補う', () => {
    const b = '\n\n## B\n';
    expect(add(`## A\n\n本文\n\n- x → [B](#b)${b}`, 'end')).toBe(`## A\n\n本文\n\nNext:\n\n- x → [B](#b)\n- [End](#end)${b}`);
    expect(add(`## A\n- [B](#b)${b}`, 'end')).toBe(`## A\n\nNext:\n\n- [B](#b)\n- [End](#end)${b}`);
    expect(add('## A\r\n\r\nRead.\r\n- [B](#b)\r\n\r\n## B\r\n', 'end')).toBe(
      '## A\r\n\r\nRead.\r\n\r\nNext:\r\n\r\n- [B](#b)\r\n- [End](#end)\r\n\r\n## B\r\n',
    );
  });

  it('内容の箇条書きに進み先が続いていれば、間に行を置いて分ける', () => {
    expect(add('## A\n\n- Read\n- [B](#b)\n\n## B\n', 'end')).toBe('## A\n\n- Read\n\nNext:\n\n- [B](#b)\n- [End](#end)\n\n## B\n');
    const mixed = '## A\n\nNext:\n\n- Read\n- [B](#b)\n\n## B\n';
    expect(add(mixed, 'end').match(/Next:/g)).toHaveLength(1);
  });

  it('番号付きリストには混ぜない', () => {
    expect(add('## A\n\n1. 一\n2. 二\n', 'a')).toBe('## A\n\n1. 一\n2. 二\n\nNext:\n\n- [A](#a)\n');
  });

  it('間に置く1行は、本文の言語にかかわらず英語にし、すでにある書き方があれば合わせる', () => {
    expect(add('## A\n\nRead the input.\n', 'end')).toBe('## A\n\nRead the input.\n\nNext:\n\n- [End](#end)\n');
    expect(add('## A\n\n`npm run build -- --watch`で確認する\n', 'end')).toContain('Next:\n\n- [End](#end)');
    const steps = '## A\r\n\r\nRead.\r\n\r\n## B\r\n\r\nNext steps:\r\n\r\n- [End](#end)\r\n';
    expect(add(steps, 'b')).toContain('Read.\r\n\r\nNext steps:\r\n\r\n- [B](#b)\r\n\r\n## B');
  });

  it('最後の進み先を消すと、間に置いた1行も消え、加え直すと元に戻る', () => {
    const source = '## A\n\n本文\n\nNext:\n\n- [B](#b)\n\n## B\n';
    const removed = apply(source, removeConnector(source, { from: 'a', index: 0 }));
    expect(removed).toBe('## A\n\n本文\n\n## B\n');
    expect(add(removed, 'b')).toBe(source);
  });

  it('記号を含む名前でも、条件なしのまま保つ', () => {
    for (const title of ['a] [b', '件数 < 10', 'x_y_z', '*必須*']) {
      const source = apply('## A\n', addStep('## A\n', { after: 'a', title }));
      const { id } = parseSkill(source).steps[1]!;
      expect(edges(add(source, id))).toEqual([['a', id, '']]);
    }
  });

  it('重複と、存在しないステップを断る', () => {
    expect(() => add('## A\n\n- [End](#end)\n', 'end')).toThrow('already');
    expect(() => add('## A\n', 'zzz')).toThrow(EditError);
  });
});

describe('上から順につなぐ', () => {
  it('すべてのステップを書いた順につなぎ、最後を終了につなぐ', () => {
    const source = '# T\n\n## A\n\n本文\n\n## Notes\n\n注意\n\n## B_1\n\n- 項目\n\n## C\n';
    const result = apply(source, connectInOrder(source));
    expect(result).toBe(
      '# T\n\n## A\n\n本文\n\nNext:\n\n- [B_1](#b_1)\n\n## Notes\n\n注意\n\n## B_1\n\n- 項目\n\nNext:\n\n- [C](#c)\n\n## C\n\nNext:\n\n- [End](#end)\n',
    );
    expect(edges(result)).toEqual([['a', 'b_1', ''], ['b_1', 'c', ''], ['c', 'end', '']]);
  });

  it('すでに進み先があれば断る', () => {
    expect(() => connectInOrder(example)).toThrow(EditError);
  });
});

describe('参照資料の追加', () => {
  it('ステップでは、分岐のリストの前に書く', () => {
    const result = apply(example, addReference(example, { step: '上長承認を依頼する', path: 'references/依頼文 (案).md' }));
    expect(result).toContain('依頼する。\n\nRead: [references/依頼文 (案).md](references/依頼文%20%28案%29.md)\n\nNext:\n\n- 承認された →');
    expect(parseSkill(result).steps[2]!.references[0]!.path).toBe('references/依頼文 (案).md');
    expect(edges(result)).toEqual(edges(example));
  });

  it('scripts/のファイルは、読む資料と区別して「実行」と書く', () => {
    expect(apply('## A\n', addReference('## A\n', { step: 'a', path: './scripts/run.py' }))).toBe('## A\n\nRun: [scripts/run.py](scripts/run.py)\n');
  });

  it('説明のないステップでは、参照の行を説明文として扱わない', () => {
    const result = apply('## A\n', addReference('## A\n', { step: 'a', path: 'a.md' }));
    expect(result).toBe('## A\n\nRead: [a.md](a.md)\n');
    expect(parseSkill(result).steps[0]!.summary).toEqual([]);
  });

  it('Referencesのリストに続け、見出しがなければ末尾に作る', () => {
    const added = apply(example, addReference(example, { path: 'scripts/register.py' }));
    expect(added.endsWith('- [経費規程](references/policy.md)\n- [scripts/register.py](scripts/register.py)\n')).toBe(true);
    expect(apply('## A\n', addReference('## A\n', { path: 'a.md' }))).toBe('## A\n\n## References\n\n- [a.md](a.md)\n');
    expect(apply('## References\n\n## A\n', addReference('## References\n\n## A\n', { path: 'a.md' }))).toBe(
      '## References\n\n- [a.md](a.md)\n\n## A\n',
    );
  });

  it('同じ資料の重複を断る', () => {
    const dotted = '## A\n\n[資料](./a/./b.md)\n\n## References\n\n- [資料](./a/b.md)\n';
    expect(() => addReference(dotted, { step: 'a', path: 'a/b.md' })).toThrow('already');
    expect(() => addReference(dotted, { path: './a/b.md' })).toThrow('already');
    expect(() => addReference(example, { path: 'references/policy.md' })).toThrow('already');
    expect(() => addReference(example, { step: '内容を確認する', path: 'references/policy.md' })).toThrow('already');
  });
});

it('追加した行だけの編集になり、その末尾で終わる', () => {
  for (const after of [undefined, '申請書を読み取る']) {
    const edit = addStep(example, { after, title: '新規' });
    expect(edit.start).toBe(edit.end);
    expect(edit.text).toBe('\n\n## 新規');
  }
});

describe('基本情報', () => {
  it('該当する値だけを書き換え、ほかの項目やコメントを残す', () => {
    const source = '---\n# メモ\nname: a # 名前\nallowed-tools:   Read\ndescription: >-\n  長い\n  説明\n---\n\n## A\n';
    expect(apply(source, setFrontmatter(source, 'name', 'b'))).toBe(source.replace('name: a', 'name: b'));
    expect(apply(source, setFrontmatter(source, 'description', '短い'))).toBe(source.replace('>-\n  長い\n  説明', '短い'));
  });

  it.each([
    ['', '---\nname: x\n---\n'],
    ['## A\n', '---\nname: x\n---\n\n## A\n'],
    ['---\ndescription: d\n---\n', '---\nname: x\ndescription: d\n---\n'],
    ['---\nname:\n---\n', '---\nname: x\n---\n'],
    ['---\nname: ""\n---\n', '---\nname: x\n---\n'],
    ['---\n---\n', '---\nname: x\n---\n'],
    ['---\r\nname: a\r\n---\r\n', '---\r\nname: x\r\n---\r\n'],
  ])('nameを設定する：%j', (source, expected) => {
    expect(apply(source, setFrontmatter(source, 'name', 'x'))).toBe(expected);
  });

  it('YAMLとして特別な意味を持つ値も、そのまま読み戻せる', () => {
    for (const value of ['a: b', '- x', '"引用"', '#x', 'true', '123', '', '改行を\n含む']) {
      const result = readForm(apply(HEAD, setFrontmatter(HEAD, 'description', value)));
      expect(result.description).toBe(value.replace('\n', ' '));
    }
  });

  it('壊れたfrontmatterには触れない', () => {
    expect(() => setFrontmatter('---\nname: "x\n---\n', 'name', 'y')).toThrow(EditError);
  });

  describe('そのほかの項目', () => {
    const matter = (lines: string) => `---\nname: a\n${lines}\n---\n\n## A\n`;
    const fields = (source: string) => readForm(source).fields.map(({ key, value }) => [key, value]);

    it.each([
      ['license', 'MIT', 'license: MIT'],
      ['license', ' Complete terms in LICENSE.txt\n', 'license: Complete terms in LICENSE.txt'],
      ['license', '独自: 詳細は別紙 # 1', 'license: "独自: 詳細は別紙 # 1"'],
      ['compatibility', '1行目\n2行目', 'compatibility: |-\n  1行目\n  2行目'],
      ['metadata', 'author: 山田\nversion: "1.0"', 'metadata:\n  author: 山田\n  version: "1.0"'],
      ['metadata', '  author: 山田', 'metadata:\n  author: 山田'],
      ['allowed-tools', 'Bash(git:*) Read', 'allowed-tools: Bash(git:*) Read'],
      ['allowed-tools', '- Read\n- Grep', 'allowed-tools:\n  - Read\n  - Grep'],
      ['disable-model-invocation', 'true', 'disable-model-invocation: true'],
      ['argument-hint', '[issue-number]', 'argument-hint: [issue-number]'],
      ['version', '"1.0"', 'version: "1.0"'],
    ])('%sに%jを加え、同じ値を読み戻し、取り除く', (key, value, lines) => {
      const source = matter('description: d');
      const added = apply(source, addField(source, key, value));
      expect(added).toBe(matter(`description: d\n${lines}`));
      const [[, shown]] = fields(added) as [[string, string]];
      expect(shown).toBe(value.trim());
      expect(apply(added, setField(added, key, shown!))).toBe(added);
      expect(apply(added, setField(added, key, ''))).toBe(source);
    });

    it('frontmatterがなければ作り、改行コードを揃える', () => {
      expect(apply('## A\n', addField('## A\n', 'license', 'MIT'))).toBe('---\nlicense: MIT\n---\n\n## A\n');
      const source = '---\r\nname: a\r\n---\r\n';
      const added = apply(source, addField(source, 'metadata', 'a: x\nb: y'));
      expect(added).toBe('---\r\nname: a\r\nmetadata:\r\n  a: x\r\n  b: y\r\n---\r\n');
      expect(fields(added)).toEqual([['metadata', 'a: x\nb: y']]);
      expect(fields(apply(source, addField(source, 'note', '1行目\n2行目')))).toEqual([['note', '1行目\n2行目']]);
    });

    it('対象の値だけを書き換え、ほかの項目やコメントを残す', () => {
      const source = matter('# メモ\nlicense:   MIT # 後で確認\nmetadata:\n    a: x # 元\n    b:\n      - y\nnote: |\n  key: 1\n  key: 2\nempty:\nlast: 1.0');
      expect(fields(source)).toEqual([
        ['license', 'MIT'],
        ['metadata', 'a: x # 元\nb:\n  - y'],
        ['note', 'key: 1\nkey: 2'],
        ['empty', ''],
        ['last', '1.0'],
      ]);
      const set = (key: string, value: string) => apply(source, setField(source, key, value));
      expect(set('license', 'Apache-2.0')).toBe(source.replace('license:   MIT', 'license: Apache-2.0'));
      expect(set('metadata', 'a: z')).toBe(source.replace('    a: x # 元\n    b:\n      - y', '  a: z'));
      expect(set('note', 'key: 1\nkey: 3')).toBe(source.replace('note: |', 'note: |-').replace('key: 2', 'key: 3'));
      expect(set('empty', 'x')).toBe(source.replace('empty:', 'empty: x'));
      expect(set('empty', '')).toBe(source.replace('empty:\n', ''));
      expect(set('metadata', '')).toBe(source.replace(/metadata:[^]*(?=note)/, ''));
      expect(set('last', '')).toBe(source.replace('last: 1.0\n', ''));
    });

    it('読み取れなくなる編集や、紛らわしい項目名を断る', () => {
      const source = matter('license: MIT');
      for (const [key, value] of [['', 'x'], ['a b', 'x'], ['a:', 'x'], ['name', 'x'], ['license', 'x'], ['x', ' '], ['metadata', '山田']]) {
        expect(() => addField(source, key!, value!)).toThrow(EditError);
      }
      expect(() => addField('---\nname: "x\n---\n', 'license', 'MIT')).toThrow(EditError);
      expect(() => addField('---\n{ name: a }\n---\n', 'license', 'MIT')).toThrow(EditError);
      expect(readForm('---\nname: "x\n---\n').fields).toEqual([]);
    });
  });

  it('タイトルを加え、変え、取り除く', () => {
    expect(apply('## A\n', setTitle('## A\n', 'T'))).toBe('# T\n\n## A\n');
    expect(apply(HEAD, setTitle(HEAD, 'T'))).toContain('---\n\n# T');
    expect(apply('# T\n\n## A\n', setTitle('# T\n\n## A\n', 'U'))).toBe('# U\n\n## A\n');
    expect(apply('# T\n\n## A\n', setTitle('# T\n\n## A\n', ''))).toBe('## A\n');
    expect(() => setTitle('## A\n', 'A')).toThrow(EditError);
  });
});

describe('予約見出し', () => {
  it('決まった順に加え、空にすると見出しごと取り除く', () => {
    let source = '# T\n\n## A\n';
    source = apply(source, setSection(source, 'references', '- r'));
    source = apply(source, setSection(source, 'overview', '- o'));
    source = apply(source, setSection(source, 'notes', '- n\n- m'));
    expect(source).toBe('# T\n\n## Overview\n\n- o\n\n## A\n\n## Notes\n\n- n\n- m\n\n## References\n\n- r\n');
    source = apply(source, setSection(source, 'notes', '変更'));
    expect(source).toContain('## Notes\n\n変更\n\n## References');
    for (const name of ['overview', 'notes', 'references'] as const) source = apply(source, setSection(source, name, ' \n'));
    expect(source).toBe('# T\n\n## A\n');
  });

  it('見出しや閉じていないコードブロックを断る', () => {
    expect(() => setSection('## A\n', 'overview', '## B')).toThrow('Headings');
    expect(() => setSection('## A\n', 'overview', '```\nx')).toThrow('code blocks');
  });
});

describe('ステップの編集', () => {
  it('名前を変えると、リンクも張り替える', () => {
    const source = '## A\n\n[**B**へ](#b "t") と [x][r]\n\n## B\n\n- [戻る](#a)\n\n## Notes\n\n[B](#b)\n\n[r]: #b\n';
    expect(apply(source, renameStep(source, 'b', '新 名'))).toBe(
      '## A\n\n[**B**へ](#新-名 "t") と [x][r]\n\n## 新 名\n\n- [戻る](#a)\n\n## Notes\n\n[新 名](#新-名)\n\n[r]: #新-名\n',
    );
    expect(apply('## a\n', renameStep('## a\n', 'a', 'A'))).toBe('## A\n');
    for (const title of ['', 'A', 'Notes', 'End']) expect(() => renameStep(source, 'b', title)).toThrow(EditError);
  });

  it('内容だけを書き換え、分岐と前後の文章を保つ', () => {
    const result = apply(example, setStepContent(example, '内容を確認する', '\n1行目\n\n- 箇条書き\n'));
    expect(result).toContain('## 内容を確認する\n\n1行目\n\n- 箇条書き\n\nNext:\n\n- 不備がある → [差し戻す](#差し戻す)');
    expect(edges(result)).toEqual(edges(example));
    expect(readForm(result).steps[1]!.content).toBe('1行目\n\n- 箇条書き');
    const again = apply(result, setStepContent(result, '内容を確認する', '1行目\n\n- 箇条書き2'));
    expect(readForm(again).steps[1]).toMatchObject({ content: '1行目\n\n- 箇条書き2', connectors: readForm(example).steps[1]!.connectors });
  });

  it.each([
    ['## A\n\n## B\n', '本文', '## A\n\n本文\n\n## B\n'],
    ['## A\n\n本文\n\n- [x](#b)\n\n## B\n', '', '## A\n\n- [x](#b)\n\n## B\n'],
    ['## A\n- [x](#b)\n\n## B\n', '本文', '## A\n\n本文\n\n- [x](#b)\n\n## B\n'],
    ['## A\r\n\r\nx\r\n', 'y\nz', '## A\r\n\r\ny\r\nz\r\n'],
    ['## A\n\n- 項目\n- [x](#b)\n\n## B\n', '文章', '## A\n\n文章\n\n- [x](#b)\n\n## B\n'],
  ])('内容を書き換える：%j', (source, content, expected) => {
    expect(apply(source, setStepContent(source, 'a', content))).toBe(expected);
  });

  it('反映できない内容を理由付きで断る', () => {
    const source = '## A\n\n## B\n';
    expect(() => setStepContent(source, 'a', '## X')).toThrow('Headings');
    expect(() => setStepContent(source, 'a', '文章\n---')).toThrow('Headings');
    expect(() => setStepContent(source, 'a', '- [x](#b)')).toThrow('Next steps');
    expect(() => setStepContent(source, 'a', '```\nx')).toThrow('code blocks');
  });

  it('進み先のないステップを取り除くと、条件なしのリンクも消え、条件付きのリンクは残る', () => {
    const source = '## A\n\n- [B](#b)\n- [x](#end)\n\n## B\n\n## C\n\n- [急ぎ](#b)\n';
    expect(countOrphanedLinks(source, 'b')).toBe(1);
    expect(apply(source, removeStep(source, 'b'))).toBe('## A\n\n- [x](#end)\n\n## C\n\n- [急ぎ](#b)\n');
  });

  it('取り除くと、進む先が1つならリンクをつなぎ替える', () => {
    const source = '## A\n\n- [x](#b)\n- [y](#end)\n\n## B\n\n本文\n\n- [C](#c)\n\n## C\n';
    expect(countOrphanedLinks(source, 'b')).toBe(0);
    expect(apply(source, removeStep(source, 'b'))).toBe('## A\n\n- [x](#c)\n- [y](#end)\n\n## C\n');
    expect(countOrphanedLinks(example, '内容を確認する')).toBe(0);
    expect(countOrphanedLinks(example, '上長承認を依頼する')).toBe(1);
    expect(checkSkill(parseSkill(apply(example, removeStep(example, '上長承認を依頼する')))).map((p) => p.code)).toEqual(['broken-link']);
    expect(apply('## A\n', removeStep('## A\n', 'a'))).toBe('');
    expect(apply('## A\n\n## B\n', removeStep('## A\n\n## B\n', 'b'))).toBe('## A\n');
  });

  it('使われていない名前を選ぶ', () => {
    expect(unusedStepTitle('')).toBe('New step');
    expect(unusedStepTitle('## 確認する\n\n本文\n')).toBe('New step');
    expect(unusedStepTitle('## New step\n\n## New step 2\n')).toBe('New step 3');
  });
});

describe('分岐の編集', () => {
  const source = '## A\n\n説明\n\n* [**強調**](#b)\n* [y](#end)\n\n## B\n';

  it('1行だけを書き換え、変えていない条件の書式を残す', () => {
    expect(apply(source, updateConnector(source, { from: 'a', index: 0, label: '強調', to: 'a' }))).toBe(source.replace('[**強調**](#b)', '**強調** → [A](#a)'));
    expect(apply(source, updateConnector(source, { from: 'a', index: 1, label: 'z]', to: 'end' }))).toBe(source.replace('[y]', 'z] → [End]'));
  });

  it('条件を空にすると、行き先の名前だけのリンクになる', () => {
    const plain = apply(source, updateConnector(source, { from: 'a', index: 0, label: '', to: 'b' }));
    expect(plain).toBe(source.replace('[**強調**]', '[B]'));
    expect(apply(plain, updateConnector(plain, { from: 'a', index: 0, label: '', to: 'a' }))).toContain('* [A](#a)');
    expect(apply(plain, updateConnector(plain, { from: 'a', index: 0, label: '急ぎ', to: 'b' }))).toContain('* 急ぎ → [B](#b)');
  });

  it('同じ条件と進み先の組の重複を断る', () => {
    expect(() => updateConnector(source, { from: 'a', index: 0, label: 'y', to: 'end' })).toThrow('already');
  });

  it('Markdownの記号や矢印を含む条件も、そのまま読み戻せる', () => {
    for (const label of ['B', '1. 件目', '- x', '+1', '[x](#b)', 'a → b', 'A ->', '*必須*', '<b>', '10万円以上', '参照：a']) {
      const result = apply(source, updateConnector(source, { from: 'a', index: 0, label, to: 'b' }));
      expect(readForm(result).steps[0]!.connectors, label).toEqual([{ label, to: 'b' }, { label: 'y', to: 'end' }]);
      expect(edges(result)[0], label).toEqual(['a', 'b', label]);
    }
  });

  it('行き先を変えても、条件の書式を残す', () => {
    const arrow = '## A\n\n- **強調** の条件 -> [B](#b)\n\n## B\n';
    expect(apply(arrow, updateConnector(arrow, { from: 'a', index: 0, label: '強調 の条件', to: 'end' }))).toBe(
      '## A\n\n- **強調** の条件 → [End](#end)\n\n## B\n',
    );
  });

  it('条件の中にリンクがある項目は、内容として扱う', () => {
    const { content, connectors, inlineConnectors } = readForm('## A\n\n- [規程](a.md)に合う → [B](#b)\n\n## B\n').steps[0]!;
    expect({ content, connectors, inlineConnectors }).toEqual({
      content: '- [規程](a.md)に合う → [B](#b)',
      connectors: [],
      inlineConnectors: [{ label: '規程に合う', to: 'b' }],
    });
  });

  it('箇条書きの内容と進み先の間に1行を置き、内容には含めない', () => {
    const list = '## A\n\n- 項目\n\n## B\n';
    const added = apply(list, addConnector(list, { from: 'a', to: 'b' }));
    expect(added).toBe('## A\n\n- 項目\n\nNext:\n\n- [B](#b)\n\n## B\n');
    expect(readForm(added).steps[0]).toMatchObject({ content: '- 項目', connectors: [{ label: '', to: 'b' }] });
    const edited = apply(added, setStepContent(added, 'a', '- 項目\n- 追加'));
    expect(edited).toBe(added.replace('- 項目', '- 項目\n- 追加'));
    expect(apply(added, removeConnector(added, { from: 'a', index: 0 }))).toBe(list);
  });

  it('1行ずつ取り除ける', () => {
    const first = apply(source, removeConnector(source, { from: 'a', index: 0 }));
    expect(first).toBe('## A\n\n説明\n\n* [y](#end)\n\n## B\n');
    expect(apply(first, removeConnector(first, { from: 'a', index: 0 }))).toBe('## A\n\n説明\n\n## B\n');
    expect(apply(source, removeConnector(source, { from: 'a', index: 1 }))).toBe(source.replace('\n* [y](#end)', ''));
  });
});

it('フォームの値を取り出す', () => {
  const form = readForm(example);
  expect(form).toMatchObject({ name: 'expense-approval', title: '経費申請の処理' });
  expect(form.sections.map((section) => section.exists)).toEqual([true, true, true, true]);
  expect(form.steps[0]).toMatchObject({ content: '金額、申請者、用途を抜き出す。', connectors: [{ label: '', to: '内容を確認する' }] });
  expect(form.steps[1]!.connectors).toHaveLength(3);
  const source = '## A\r\n\r\n\r\n本文\r\n\r\n###  準備 `x`\r\n\r\n#### 細部\r\n\r\n### 実行\r\n\r\n- [End](#end)\r\n';
  const { content, details } = readForm(source).steps[0]!;
  expect(details.map(({ title, line }) => [title, line])).toEqual([['準備 x', 5], ['実行', 9]]);
  expect(details.map(({ offset }) => content.slice(offset).split('\n')[0])).toEqual(['###  準備 `x`', '### 実行']);

  const inline = readForm('## A\n\n[済んだら](#b)進む。\n\n## B\n').steps[0]!;
  expect(inline).toMatchObject({ connectors: [], inlineConnectors: [{ label: '済んだら', to: 'b' }] });
});

describe('ユーザーに確認すること', () => {
  const set = (source: string, value: string) => apply(source, setAsks(source, 'a', value));
  const source = '## A\n\n説明\n\nNext:\n\n- [B](#b)\n\n## B\n';
  const asked = '## A\n\n説明\n\nAsk the user:\n\n- 金額\n- 登録してよいか\n\nNext:\n\n- [B](#b)\n\n## B\n';

  it('内容と進み先の間に書き、空にすると元に戻る', () => {
    expect(set(source, '金額\n\n- 登録してよいか\n')).toBe(asked);
    expect(readForm(asked).steps[0]).toMatchObject({ content: '説明', asks: '金額\n登録してよいか', inlineAsks: [], connectors: [{ label: '', to: 'b' }] });
    expect(set(asked, '1. `金額`')).toBe(asked.replace('- 金額\n- 登録してよいか', '- `金額`'));
    expect(set(asked, ' \n')).toBe(source);
    expect(set(source, '')).toBe(source);
  });

  it.each([
    ['本文も進み先もない', '## A\n', '## A\n\nAsk the user:\n\n- x\n'],
    ['見出しの直後に次の見出しがある', '## A\n## B\n', '## A\n\nAsk the user:\n\n- x\n\n## B\n'],
    ['「Next:」のない進み先', '## A\n\n- [B](#b)\n\n## B\n', '## A\n\nAsk the user:\n\n- x\n\nNext:\n\n- [B](#b)\n\n## B\n'],
    ['箇条書きに続く進み先', '## A\n\n- 項目\n- [B](#b)\n\n## B\n', '## A\n\n- 項目\n\nAsk the user:\n\n- x\n\nNext:\n\n- [B](#b)\n\n## B\n'],
    ['CRLF', '## A\r\n\r\n本文\r\n', '## A\r\n\r\n本文\r\n\r\nAsk the user:\r\n\r\n- x\r\n'],
  ])('加える：%s', (_, before, after) => {
    expect(set(before, 'x')).toBe(after);
  });

  it('内容、進み先、資料を変えても残る', () => {
    const asks = (text: string) => readForm(text).steps[0]!.asks;
    for (const content of ['', '- 項目', '文章\n\n### 詳細']) {
      const edited = apply(asked, setStepContent(asked, 'a', content));
      expect(readForm(edited).steps[0]).toMatchObject({ content, asks: '金額\n登録してよいか', connectors: [{ to: 'b' }] });
    }
    const removed = apply(asked, removeConnector(asked, { from: 'a', index: 0 }));
    expect(removed).toBe('## A\n\n説明\n\nAsk the user:\n\n- 金額\n- 登録してよいか\n\n## B\n');
    expect(apply(removed, addConnector(removed, { from: 'a', to: 'b' }))).toBe(asked);
    const referred = apply(asked, addReference(asked, { step: 'a', path: 'docs/a.md' }));
    expect(referred).toContain('説明\n\nRead: [docs/a.md](docs/a.md)\n\nAsk the user:');
    expect(asks(referred)).toBe('金額\n登録してよいか');
  });

  it('1行で書けないものや途中に書いたものは、内容として扱う', () => {
    const middle = readForm('## A\n\nAsk the user:\n\n- 途中\n\n続き\n\nAsk the user:\n\n- 末尾\n').steps[0]!;
    expect(middle).toMatchObject({ content: 'Ask the user:\n\n- 途中\n\n続き', asks: '末尾', inlineAsks: ['途中'] });
    const nested = readForm('## A\n\nAsk the user:\n\n- 親\n  - 子\n').steps[0]!;
    expect(nested).toMatchObject({ content: 'Ask the user:\n\n- 親\n  - 子', asks: '' });
  });

  it('反映できない値を理由付きで断る', () => {
    expect(() => setAsks('## A\n\n## B\n', 'a', '済んだ → [B](#b)')).toThrow('Next steps');
    expect(() => setStepContent(source, 'a', 'Ask the user:\n\n- 金額')).toThrow('Ask the user');
  });
});

describe('条件なしの進み先', () => {
  it('文言が行き先の名前と同じなら、条件なしとして扱う', () => {
    expect(edges('## A\n\n- [C](#c)\n\n## B\n\n- [End](#end)\n\n## C\n\n- [End](#end)\n')).toEqual([
      ['a', 'c', ''],
      ['b', 'end', ''],
      ['c', 'end', ''],
    ]);
  });

  it('名前の変更や削除のあとも、条件なしのまま保つ', () => {
    const source = '## A\n\n- [C](#c)\n\n## B\n\n- 急ぎ → [C](#c)\n- [x](#a)\n\n## C\n\n- [D](#d)\n\n## D\n';
    const renamed = apply(source, renameStep(source, 'c', 'N_1'));
    expect(renamed).toContain('- [N_1](#n_1)');
    expect(edges(renamed).slice(0, 2)).toEqual([['a', 'n_1', ''], ['b', 'n_1', '急ぎ']]);
    expect(edges(apply(source, removeStep(source, 'c'))).slice(0, 2)).toEqual([['a', 'd', ''], ['b', 'd', '急ぎ']]);
  });
});
