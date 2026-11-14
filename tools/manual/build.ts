// SPDX-License-Identifier: Apache-2.0
/**
 * Builds the manual for every language (section 8.1):
 *
 *   pnpm manual
 *
 * It reads the English pages in `docs/manual/en` and the command reference
 * in `docs/manual/reference.json`, with the translated sections of
 * `docs/manual/translations/<language>.json` (made by `pnpm translate:manual`), and writes
 * `packages/locales/manual/<language>.json`, with each language's command
 * names and its Logo converted by the Code Translator. The output is
 * committed; a test checks that it is up to date.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { LanguageCode } from '../../packages/locales/src/build';
import { buildManual, checkLinks, MANUAL_LANGUAGES, readPages, type ReferenceSource } from '../../packages/locales/src/manual-build';
import type { ManualTranslation } from '../../packages/locales/src/manual-sections';

const here = dirname(fileURLToPath(import.meta.url));
const sources = join(here, '../../docs/manual');
const output = join(here, '../../packages/locales/manual');

export function manualSources(): { pages: ReturnType<typeof readPages>; reference: ReferenceSource } {
  const folder = join(sources, 'en');
  const pages = readPages(readdirSync(folder).filter((name) => name.endsWith('.md')).map((name) => readFileSync(join(folder, name), 'utf8')));
  checkLinks(pages);
  const reference = JSON.parse(readFileSync(join(sources, 'reference.json'), 'utf8')) as ReferenceSource;
  return { pages, reference };
}

/** A language's translated sections, if any. */
export function manualTranslation(language: LanguageCode): ManualTranslation | undefined {
  const file = join(sources, 'translations', `${language}.json`);
  return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as ManualTranslation) : undefined;
}

const { pages, reference } = manualSources();
for (const language of MANUAL_LANGUAGES) {
  const manual = buildManual(language, pages, reference, manualTranslation(language));
  writeFileSync(join(output, `${language}.json`), `${JSON.stringify(manual)}\n`, 'utf8');
}
console.log(`Manual built: ${pages.length} pages and ${reference.groups.reduce((sum, group) => sum + group.commands.length, 0)} commands, in ${MANUAL_LANGUAGES.length} languages.`);
