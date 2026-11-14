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
    if (!info.path) continue;
    // The project's own packages are not listed, but what they bundle is.
    if (name.startsWith('@xlogo-next/')) {
      visit(info.dependencies);
      continue;
    }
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

// Bundled data that is not a package: the SoundFont of the sound commands (6.15).
const soundFontLicence = readFileSync(join(repository, 'packages/sound/assets/MuseScore_General_License.md'), 'utf8').trim();
sections.push(`MuseScore_General.sf3 (SoundFont, by S. Christian Collins)
${'-'.repeat(60)}
${soundFontLicence}
`);

mkdirSync(join(desktop, 'dist'), { recursive: true });
writeFileSync(
  join(desktop, 'dist/THIRD-PARTY-NOTICES.txt'),
  `Third-party components bundled in XLogo-Next\n\n${sections.join('\n')}`,
);
console.log(`Listed ${sections.length} bundled packages.`);
