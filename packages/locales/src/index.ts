// SPDX-License-Identifier: Apache-2.0
import { completeTable, dataKey, type DataKey, type Language, type LanguageCode, languageWordsFor, type NameTable, needsEnglishNames } from './build';

export * from './build';

/**
 * The application loads one language's command table at a time, so that the
 * other nine cost no memory (decided 2026-11-11, when 2D memory reached the
 * budget on the reference laptop). Each table is its own bundle chunk.
 * Tests and tools that want every table use `./all` instead.
 */
const tables: Readonly<Record<DataKey, () => Promise<{ default: NameTable }>>> = {
  ar: () => import('../../../test-data/XLogo-Next-Reference-Data/commands/ar.json'),
  ca: () => import('../../../test-data/XLogo-Next-Reference-Data/commands/ca.json'),
  de: () => import('../../../test-data/XLogo-Next-Reference-Data/commands/de.json'),
  el: () => import('../../../test-data/XLogo-Next-Reference-Data/commands/el.json'),
  en: () => import('../../../test-data/XLogo-Next-Reference-Data/commands/en.json'),
  es: () => import('../../../test-data/XLogo-Next-Reference-Data/commands/es.json'),
  fr: () => import('../../../test-data/XLogo-Next-Reference-Data/commands/fr.json'),
  hu: () => import('../../../test-data/XLogo-Next-Reference-Data/commands/hu.json'),
  it: () => import('../../../test-data/XLogo-Next-Reference-Data/commands/it.json'),
  pt: () => import('../../../test-data/XLogo-Next-Reference-Data/commands/pt.json'),
};

/** Loads one language: its command table, plus the English one only if it lacks some commands. */
export async function loadLanguage(language: LanguageCode): Promise<Language> {
  const captured = (await tables[dataKey(language)]()).default;
  const english = needsEnglishNames(language) ? (await tables.en()).default : undefined;
  return { code: language, names: completeTable(language, captured, english), words: languageWordsFor(language) };
}

export * from './message-format';
export * from './ui';
export * from './code-translator';
export * from './manual';
// For the Translate editor, which loads them only when it opens.
export { checkTranslation, keyContext, type TranslationProblem } from './ui-checks';
export * from './translation-notes';
