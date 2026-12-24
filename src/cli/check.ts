import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { END_ID, checkSkill, findMissing, parseSkill, renderSvg } from '../core';

const USAGE = `使い方: node check.cjs <SKILL.md> [--original <元のSKILL.md>] [--svg <出力先.svg>]

SKILL.mdの記法を検査し、流れを表示する。
  --original  元のSKILL.mdと見比べ、消えたコード、リンク、frontmatterの値を表示する
  --svg       ワークフロー図をSVGで書き出す

エラーか警告があれば終了コードは1、使い方の誤りは2、それ以外は0になる。`;

const SEVERITIES = { error: 'エラー', warning: '警告', info: '注意' } as const;
const KINDS = { frontmatter: 'frontmatter', code: 'コード', link: 'リンク' } as const;

function main(): number {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { original: { type: 'string' }, svg: { type: 'string' }, help: { type: 'boolean' } },
  });
  const [file] = positionals;
  if (values.help || !file || positionals.length > 1) {
    console.log(USAGE);
    return values.help ? 0 : 2;
  }

  const source = readFileSync(file, 'utf8');
  const doc = parseSkill(source);
  const titles = new Map([...doc.steps.map((step) => [step.id, step.title] as const), [END_ID, '終了'] as const]);

  console.log(`流れ（${doc.steps.length}ステップ）`);
  doc.steps.forEach((step, index) => {
    console.log(`${index + 1}. ${step.title}`);
    for (const edge of doc.edges.filter(({ from }) => from === step.id)) {
      console.log(`   ${edge.label ? `${edge.label} ` : ''}→ ${titles.get(edge.to)}`);
    }
  });

  const problems = checkSkill(doc).map(({ severity, message, range }) => ({ severity, message, line: range.start.line }));
  const folder = basename(dirname(resolve(file)));
  if (doc.frontmatter?.name && doc.frontmatter.name !== folder) {
    const message = `nameの「${doc.frontmatter.name}」とフォルダー名の「${folder}」が違います。読み込まないツールがあるため、揃えてください。`;
    problems.push({ severity: 'warning', message, line: doc.frontmatter.range.start.line });
  }
  for (const { path, range } of doc.steps.flatMap((step) => step.references)) {
    if (!existsSync(resolve(dirname(file), path))) {
      problems.push({ severity: 'warning', message: `リンク先の「${path}」がありません。`, line: range.start.line });
    }
  }
  console.log(`\n記法の問題: ${problems.length}件`);
  for (const { severity, message, line } of problems) console.log(`- ${SEVERITIES[severity]}（${line + 1}行目）：${message}`);

  if (values.original) {
    const missing = findMissing(readFileSync(values.original, 'utf8'), source);
    console.log(`\n元のSkillから消えたもの: ${missing.length}件（文章の意味は比べていない）`);
    for (const { kind, text, line } of missing) console.log(`- ${KINDS[kind]}（元の${line + 1}行目）：${text}`);
  }
  if (values.svg) {
    writeFileSync(values.svg, renderSvg(doc));
    console.log(`\n図を書き出しました: ${values.svg}`);
  }
  return problems.some(({ severity }) => severity !== 'info') ? 1 : 0;
}

try {
  process.exitCode = main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 2;
}
