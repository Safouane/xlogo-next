// SPDX-License-Identifier: Apache-2.0
// Gathers what the reference laptop needs into one folder, carry/, at the repository root.
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const desktop = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repository = resolve(desktop, '../..');
const carry = join(repository, 'carry');

const { version } = JSON.parse(readFileSync(join(desktop, 'package.json'), 'utf8'));
const setup = `XLogo-Next-Setup-${version}-x64.exe`;
if (!readdirSync(join(desktop, 'release')).includes(setup)) throw new Error(`${setup} not found. Run pnpm dist first.`);

rmSync(carry, { recursive: true, force: true });
mkdirSync(carry);
copyFileSync(join(desktop, 'release', setup), join(carry, setup));
// cmd.exe and Windows PowerShell need CRLF line endings, whatever the checkout used.
for (const name of ['Run-Benchmark.cmd', 'Run-Benchmark-Series.cmd', 'Run-Benchmark-Series.ps1']) {
  const script = readFileSync(join(desktop, 'build/laptop', name), 'utf8');
  writeFileSync(join(carry, name), script.replace(/\r?\n/g, '\r\n'));
}
copyFileSync(join(repository, 'docs/reference-laptop.md'), join(carry, 'README-reference-laptop.md'));
console.log(`Ready to carry: ${carry}`);
