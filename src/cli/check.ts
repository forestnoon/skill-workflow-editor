import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { END_ID, LABELS, checkSkill, findMissing, parseSkill, renderSvg } from '../core';

const USAGE = `Usage: node check.cjs <SKILL.md> [--original <original SKILL.md>] [--svg <output.svg>]

Checks the notation of a SKILL.md file and prints its flow.
  --original  Compare with the original SKILL.md and list the code, links, and frontmatter values that are gone
  --svg       Write the workflow diagram as an SVG file

Exits with 1 if there are errors or warnings, 2 on incorrect usage, and 0 otherwise.`;

const SEVERITIES = { error: 'Error', warning: 'Warning', info: 'Info' } as const;
const KINDS = { frontmatter: 'Frontmatter', code: 'Code', link: 'Link' } as const;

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
  const titles = new Map([...doc.steps.map((step) => [step.id, step.title] as const), [END_ID, LABELS[doc.language].end] as const]);

  console.log(`Flow (steps: ${doc.steps.length})`);
  doc.steps.forEach((step, index) => {
    console.log(`${index + 1}. ${step.title}`);
    for (const edge of doc.edges.filter(({ from }) => from === step.id)) {
      console.log(`   ${edge.label ? `${edge.label} ` : ''}→ ${titles.get(edge.to)}`);
    }
  });

  const problems = checkSkill(doc).map(({ severity, message, range }) => ({ severity, message, line: range.start.line }));
  const folder = basename(dirname(resolve(file)));
  if (doc.frontmatter?.name && doc.frontmatter.name !== folder) {
    const message = `The name "${doc.frontmatter.name}" does not match the folder name "${folder}". Some tools will not load the skill unless they match.`;
    problems.push({ severity: 'warning', message, line: doc.frontmatter.range.start.line });
  }
  for (const { path, range } of doc.steps.flatMap((step) => step.references)) {
    if (!existsSync(resolve(dirname(file), path))) {
      problems.push({ severity: 'warning', message: `The linked file "${path}" does not exist.`, line: range.start.line });
    }
  }
  console.log(`\nNotation problems: ${problems.length}`);
  for (const { severity, message, line } of problems) console.log(`- ${SEVERITIES[severity]} (line ${line + 1}): ${message}`);

  if (values.original) {
    const missing = findMissing(readFileSync(values.original, 'utf8'), source);
    console.log(`\nMissing from the original: ${missing.length} (the meaning of the text is not compared)`);
    for (const { kind, text, line } of missing) console.log(`- ${KINDS[kind]} (line ${line + 1} of the original): ${text}`);
  }
  if (values.svg) {
    writeFileSync(values.svg, renderSvg(doc));
    console.log(`\nWrote the diagram to ${values.svg}`);
  }
  return problems.some(({ severity }) => severity !== 'info') ? 1 : 0;
}

try {
  process.exitCode = main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 2;
}
