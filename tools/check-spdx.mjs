// SPDX-License-Identifier: Apache-2.0
// Fails if a source file tracked or about to be tracked by git lacks an SPDX header.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const CHECKED = /\.(ts|tsx|mjs|cjs|js|css|html|nsh|cmd|ps1|yml)$/;
const output = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' });

const missing = output
  .split('\n')
  .filter((file) => CHECKED.test(file))
  .filter((file) => !readFileSync(file, 'utf8').slice(0, 300).includes('SPDX-License-Identifier: Apache-2.0'));

if (missing.length > 0) {
  console.error(`Missing SPDX header:\n  ${missing.join('\n  ')}`);
  process.exit(1);
}
console.log('SPDX headers present.');
