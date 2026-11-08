// SPDX-License-Identifier: Apache-2.0
// Collects the licence text of every package bundled into the renderer.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const desktop = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repository = resolve(desktop, '../..');
const shell = process.platform === 'win32';
const output = execFileSync('pnpm', ['--filter', '@xlogo-next/ui', 'list', '--prod', '--depth', 'Infinity', '--json'], {
  cwd: repository,
  encoding: 'utf8',
  shell,
  maxBuffer: 64 * 1024 * 1024,
});

const packages = new Map();
function visit(dependencies) {
  for (const [name, info] of Object.entries(dependencies ?? {})) {
    if (!info.path || name.startsWith('@xlogo-next/')) continue;
    packages.set(`${name}@${info.version}`, { name, version: info.version, path: info.path });
    visit(info.dependencies);
  }
}
for (const project of JSON.parse(output)) visit(project.dependencies);

const sections = [...packages.values()]
  .sort((a, b) => a.name.localeCompare(b.name))
  .map(({ name, version, path }) => {
    const licenceFile = existsSync(path) ? readdirSync(path).find((file) => /^(licen[cs]e|copying)/i.test(file)) : undefined;
    if (!licenceFile) throw new Error(`No licence file found for ${name}@${version} in ${path}`);
    return `${name} ${version}\n${'-'.repeat(60)}\n${readFileSync(join(path, licenceFile), 'utf8').trim()}\n`;
  });

mkdirSync(join(desktop, 'dist'), { recursive: true });
writeFileSync(
  join(desktop, 'dist/THIRD-PARTY-NOTICES.txt'),
  `Third-party components bundled in XLogo-Next\n\n${sections.join('\n')}`,
);
console.log(`Listed ${sections.length} bundled packages.`);
