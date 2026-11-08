// SPDX-License-Identifier: Apache-2.0
// Gathers what the reference laptop needs into one folder, carry/, at the repository root.
import { copyFileSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const desktop = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repository = resolve(desktop, '../..');
const carry = join(repository, 'carry');

const setup = readdirSync(join(desktop, 'release')).find((file) => /^XLogo-Next-Setup-.*\.exe$/.test(file));
if (!setup) throw new Error('No installer found. Run pnpm dist first.');

rmSync(carry, { recursive: true, force: true });
mkdirSync(carry);
copyFileSync(join(desktop, 'release', setup), join(carry, setup));
copyFileSync(join(desktop, 'build/laptop/Run-Benchmark.cmd'), join(carry, 'Run-Benchmark.cmd'));
copyFileSync(join(repository, 'docs/reference-laptop.md'), join(carry, 'README-reference-laptop.md'));
console.log(`Ready to carry: ${carry}`);
