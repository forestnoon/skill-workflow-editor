import { readFileSync } from 'node:fs';
import { build } from 'esbuild';
import { expect, it } from 'vitest';

it('コミットする検査用スクリプトとライセンスの一覧が、今のソースから作ったものと一致する', async () => {
  // @ts-expect-error ビルドの設定には型の定義がない。
  const { targets } = await import('../esbuild.targets.mjs');
  // @ts-expect-error 同上
  const { noticesFor } = await import('../licenses.mjs');
  const options = targets.find(({ outfile }: { outfile: string }) => outfile.endsWith('check.cjs'));
  const result = await build({ ...options, write: false, metafile: true, logLevel: 'silent' });
  const committed = readFileSync(options.outfile, 'utf8').replace(/\r\n/g, '\n');
  expect(committed === result.outputFiles![0]!.text.replace(/\r\n/g, '\n'), 'npm run buildを実行してください').toBe(true);
  const notices = readFileSync(options.outfile.replace('check.cjs', 'THIRD_PARTY_NOTICES.txt'), 'utf8').replace(/\r\n/g, '\n');
  expect(notices).toBe(noticesFor(result.metafile));
}, 30_000);
