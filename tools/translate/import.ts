// SPDX-License-Identifier: Apache-2.0
/**
 * Merges corrections exported from Help > Translate into the project
 * (decision M5):
 *
 *   pnpm translate:import <file> [--dry-run]
 *
 * Each correction must pass the checks of section 10.4; one that fails, or
 * names a string that no longer exists, is listed and left out. The others
 * go into `ui/overrides/<language>.json`, which regeneration never touches,
 * and into `ui/<language>.json` at once. The manual is rebuilt, since it
 * names menus and buttons with the interface's words.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { languageCodes, type LanguageCode } from '../../packages/locales/src/build';
import { checkTranslation } from '../../packages/locales/src/ui-checks';
import { englishStrings } from '../../packages/locales/src/ui';
import { options, readJson, root, uiFolder, writeJson } from './common';

interface CorrectionsFile {
  format: string;
  version: number;
  language: string;
  app?: string;
  corrections: Record<string, unknown>;
}

const { flag } = options();
const dryRun = flag('dry-run');

/** Keys in the order of the English file, so the files stay easy to compare. */
const inEnglishOrder = (entries: Record<string, string>): Record<string, string> => {
  const order = Object.keys(englishStrings);
  const rank = (key: string): number => (order.includes(key) ? order.indexOf(key) : order.length);
  return Object.fromEntries(Object.entries(entries).sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b)));
};

function main(): void {
  const path = process.argv.slice(2).find((arg, index, all) => index > 0 && !arg.startsWith('--') && all[0] === 'import');
  if (!path) throw new Error('Usage: pnpm translate:import <corrections file> [--dry-run]');
  const file = JSON.parse(readFileSync(resolve(path), 'utf8')) as CorrectionsFile;
  if (file.format !== 'xlogo-next-corrections' || file.version !== 1) throw new Error('Not a corrections file exported by XLogo-Next (format xlogo-next-corrections, version 1).');
  const language = file.language as LanguageCode;
  if (!languageCodes.includes(language) || language === 'en') throw new Error(`Unknown or English language "${file.language}".`);
  if (typeof file.corrections !== 'object' || file.corrections === null) throw new Error('The file has no corrections.');

  const accepted: Record<string, string> = {};
  const refused: string[] = [];
  for (const [key, text] of Object.entries(file.corrections)) {
    if (typeof text !== 'string') {
      refused.push(`  ${key}: not text`);
      continue;
    }
    const problems = checkTranslation(language, { [key]: text });
    if (problems.length > 0) refused.push(`  ${key}: ${problems.map((entry) => entry.problem).join('; ')}`);
    else accepted[key] = text;
  }

  const overridesFile = join(uiFolder, 'overrides', `${language}.json`);
  const overrides = readJson<Record<string, string>>(overridesFile, {});
  const changed = Object.entries(accepted).filter(([key, text]) => overrides[key] !== text);
  console.log(`${language}: ${Object.keys(accepted).length} correction(s) accepted, ${changed.length} new or changed${file.app ? `, from XLogo-Next ${file.app}` : ''}.`);
  for (const [key, text] of changed) console.log(`  ${key}: ${overrides[key] === undefined ? '' : `${JSON.stringify(overrides[key])} -> `}${JSON.stringify(text)}`);
  if (refused.length > 0) console.warn(`Left out:\n${refused.join('\n')}`);
  if (dryRun || changed.length === 0) return;

  writeJson(overridesFile, inEnglishOrder({ ...overrides, ...accepted }));
  const stringsFile = join(uiFolder, `${language}.json`);
  writeJson(stringsFile, inEnglishOrder({ ...readJson<Record<string, string>>(stringsFile, {}), ...accepted }));
  execFileSync(process.execPath, [join(root, 'tools/manual/run.mjs')], { cwd: root, stdio: 'inherit' });
  console.log(`Written: ui/overrides/${language}.json and ui/${language}.json; the manual is rebuilt.`);
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
