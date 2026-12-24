import { writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import * as esbuild from 'esbuild';
import { targets } from './esbuild.targets.mjs';
import { noticesFor } from './licenses.mjs';

if (process.argv.includes('--watch')) {
  for (const options of targets) await (await esbuild.context(options)).watch();
} else {
  for (const options of targets) {
    const { metafile } = await esbuild.build({ ...options, metafile: true });
    writeFileSync(`${dirname(options.outfile)}/THIRD_PARTY_NOTICES.txt`, noticesFor(metafile));
  }
}
