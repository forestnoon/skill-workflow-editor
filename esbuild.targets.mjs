const common = { bundle: true, platform: 'node', format: 'cjs', target: 'node20', logLevel: 'info' };
export const targets = [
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
