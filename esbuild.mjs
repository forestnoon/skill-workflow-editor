import * as esbuild from 'esbuild';
import { targets } from './esbuild.targets.mjs';

if (process.argv.includes('--watch')) {
  for (const options of targets) await (await esbuild.context(options)).watch();
} else {
  await Promise.all(targets.map((options) => esbuild.build(options)));
}
