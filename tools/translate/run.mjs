// SPDX-License-Identifier: Apache-2.0
// Bundles translate.ts with esbuild, so it can use the locales package's
// TypeScript and JSON as they are, then runs it with the same arguments.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const here = dirname(fileURLToPath(import.meta.url));
const folder = mkdtempSync(join(tmpdir(), 'xlogo-translate-'));
const outfile = join(folder, 'translate.mjs');
try {
  await build({ entryPoints: [join(here, 'translate.ts')], bundle: true, platform: 'node', format: 'esm', target: 'node22', outfile, logLevel: 'warning', define: { 'import.meta.url': JSON.stringify(pathToFileURL(join(here, 'translate.ts')).href) } });
  await import(pathToFileURL(outfile).href);
} finally {
  process.on('exit', () => rmSync(folder, { recursive: true, force: true }));
}
