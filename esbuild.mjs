import * as esbuild from 'esbuild';

const common = { bundle: true, platform: 'node', format: 'cjs', target: 'node20', logLevel: 'info' };
const targets = [
  {
    ...common,
    entryPoints: ['src/extension/extension.ts'],
    outfile: 'dist/extension.js',
    external: ['vscode'],
    sourcemap: true,
  },
  // 変換用のSkillをフォルダーごとコピーするだけで使えるように、検査用のスクリプトを1つのファイルにまとめる。
  {
    ...common,
    entryPoints: ['src/cli/check.ts'],
    outfile: 'skills/convert-skill-to-workflow/scripts/check.cjs',
    minify: true,
  },
];

if (process.argv.includes('--watch')) {
  for (const options of targets) await (await esbuild.context(options)).watch();
} else {
  await Promise.all(targets.map((options) => esbuild.build(options)));
}
