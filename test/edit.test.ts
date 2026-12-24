import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EditError, addBranch, addReference, addStep, checkSkill, parseSkill, validateStepTitle, type TextEdit } from '../src/core';

const HEAD = '---\nname: sample\ndescription: テスト用\n---\n\n';
const example = readFileSync(new URL('./fixtures/expense-approval/SKILL.md', import.meta.url), 'utf8').replace(/\r\n/g, '\n');

const apply = (source: string, { start, end, text }: TextEdit) => source.slice(0, start) + text + source.slice(end);
const edges = (source: string) => parseSkill(source).edges.map(({ from, to, label }) => [from, to, label]);

describe('ステップの追加', () => {
  it('自動でつながるステップの間に入る', () => {
    const result = apply('## A\n\n本文\n\n## B\n', addStep('## A\n\n本文\n\n## B\n', { after: 'a', title: '新規' }));
    expect(result).toBe('## A\n\n本文\n\n## 新規\n\n## B\n');
  });

  it('リンクで行き先を決めているステップには、条件付きのリンクも加える', () => {
    const result = apply(example, addStep(example, { after: '上長承認を依頼する', title: '追加情報を求める', condition: '判断できない' }));
    expect(result).toContain('- [却下された](#差し戻す)\n- [判断できない](#追加情報を求める)\n\n## 追加情報を求める\n\n## 台帳に登録する');
    expect(checkSkill(parseSkill(result))).toEqual([]);
    expect(() => addStep(example, { after: '上長承認を依頼する', title: 'X' })).toThrow(EditError);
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
      expect(validateStepTitle(source, title), title).toEqual(expect.any(String));
    }
    expect(validateStepTitle(source, 'B')).toBeUndefined();
  });

  it('閉じていないコードブロックの中には書き込まない', () => {
    expect(() => addStep('## A\n\n```\ncode\n', { after: 'a', title: 'N' })).toThrow(EditError);
  });
});

describe('分岐の追加', () => {
  it('自動でつながっていた先を「それ以外」として残す', () => {
    const source = '## A\n\n本文\n\n## B\n\n## C\n';
    const result = apply(source, addBranch(source, { from: 'a', to: 'c', label: '急ぎ' }));
    expect(result).toBe('## A\n\n本文\n\n- [急ぎ](#c)\n- [それ以外](#b)\n\n## B\n\n## C\n');
  });

  it('自動でつながっていた先に条件を付けるだけなら、1行だけ加える', () => {
    const source = '## A\n\n## B\n';
    expect(apply(source, addBranch(source, { from: 'a', to: 'b', label: '完了' }))).toBe('## A\n\n- [完了](#b)\n\n## B\n');
  });

  it('既存の分岐のリストに、同じ書き方で続ける', () => {
    const source = '## A\n\n  * [x](#b)\n\n補足\n\n## B\n';
    expect(apply(source, addBranch(source, { from: 'a', to: 'end', label: 'y' }))).toBe('## A\n\n  * [x](#b)\n  * [y](#end)\n\n補足\n\n## B\n');
  });

  it('番号付きリストには混ぜない', () => {
    const source = '## A\n\n1. 一\n2. 二\n';
    expect(apply(source, addBranch(source, { from: 'a', to: 'a', label: '失敗' }))).toBe('## A\n\n1. 一\n2. 二\n\n- [失敗](#a)\n- [それ以外](#end)\n');
  });

  it('記号を含む条件を保つ', () => {
    const source = '## A\n\n## B\n';
    for (const label of ['a] [b', '件数 < 10', 'x_y_z', '*必須*']) {
      expect(edges(apply(source, addBranch(source, { from: 'a', to: 'b', label })))[0]).toEqual(['a', 'b', label]);
    }
  });

  it('重複、空の条件、存在しないステップを断る', () => {
    const source = '## A\n\n- [x](#end)\n';
    expect(() => addBranch(source, { from: 'a', to: 'end', label: 'x' })).toThrow('同じ分岐');
    expect(() => addBranch(source, { from: 'a', to: 'end', label: ' ' })).toThrow(EditError);
    expect(() => addBranch(source, { from: 'a', to: 'zzz', label: 'y' })).toThrow(EditError);
  });
});

describe('参照資料の追加', () => {
  it('ステップでは、分岐のリストの前に書く', () => {
    const result = apply(example, addReference(example, { step: '上長承認を依頼する', path: 'references/依頼文 (案).md', label: '依頼文' }));
    expect(result).toContain('依頼する。\n\n参照：[依頼文](references/依頼文%20%28案%29.md)\n\n- [承認された]');
    expect(parseSkill(result).steps[2]!.references[0]!.path).toBe('references/依頼文 (案).md');
    expect(edges(result)).toEqual(edges(example));
  });

  it('説明のないステップでは、参照の行を説明文として扱わない', () => {
    const result = apply('## A\n', addReference('## A\n', { step: 'a', path: 'a.md', label: '資料' }));
    expect(result).toBe('## A\n\n参照：[資料](a.md)\n');
    expect(parseSkill(result).steps[0]!.summary).toBe('');
  });

  it('Referencesのリストに続け、見出しがなければ末尾に作る', () => {
    const added = apply(example, addReference(example, { path: 'scripts/register.py', label: '登録' }));
    expect(added.endsWith('- [経費規程](references/policy.md)\n- [登録](scripts/register.py)\n')).toBe(true);
    expect(apply('## A\n', addReference('## A\n', { path: 'a.md', label: '資料' }))).toBe('## A\n\n## References\n\n- [資料](a.md)\n');
    expect(apply('## References\n\n## A\n', addReference('## References\n\n## A\n', { path: 'a.md', label: '資料' }))).toBe(
      '## References\n\n- [資料](a.md)\n\n## A\n',
    );
  });

  it('同じ資料の重複を断る', () => {
    expect(() => addReference(example, { path: 'references/policy.md', label: 'x' })).toThrow('すでに');
    expect(() => addReference(example, { step: '内容を確認する', path: 'references/policy.md', label: 'x' })).toThrow('すでに');
  });
});

it('追加した行だけの編集になり、その末尾で終わる', () => {
  for (const after of [undefined, '申請書を読み取る']) {
    const edit = addStep(example, { after, title: '新規' });
    expect(edit.start).toBe(edit.end);
    expect(edit.text).toBe('\n\n## 新規');
  }
});
