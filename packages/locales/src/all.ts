// SPDX-License-Identifier: Apache-2.0
import ar from '../../../test-data/XLogo-Next-Reference-Data/commands/ar.json';
import ca from '../../../test-data/XLogo-Next-Reference-Data/commands/ca.json';
import de from '../../../test-data/XLogo-Next-Reference-Data/commands/de.json';
import el from '../../../test-data/XLogo-Next-Reference-Data/commands/el.json';
import en from '../../../test-data/XLogo-Next-Reference-Data/commands/en.json';
import es from '../../../test-data/XLogo-Next-Reference-Data/commands/es.json';
import fr from '../../../test-data/XLogo-Next-Reference-Data/commands/fr.json';
import hu from '../../../test-data/XLogo-Next-Reference-Data/commands/hu.json';
import it from '../../../test-data/XLogo-Next-Reference-Data/commands/it.json';
import pt from '../../../test-data/XLogo-Next-Reference-Data/commands/pt.json';
import { completeTable, dataKey, type DataKey, type Language, type LanguageCode, languageWordsFor, type NameTable } from './build';

export * from './build';

/**
 * Every language's table, loaded at once. For tests and tools; the
 * application loads one language at a time through `./index`.
 */
const captured: Readonly<Record<DataKey, NameTable>> = { ar, ca, de, el, en, es, fr, hu, it, pt };

const tables = new Map<LanguageCode, NameTable>();

export function commandTableFor(language: LanguageCode): NameTable {
  let table = tables.get(language);
  if (!table) {
    table = completeTable(language, captured[dataKey(language)], en);
    tables.set(language, table);
  }
  return table;
}

/** Every name, including aliases, for syntax highlighting. */
export function allCommandNames(language: LanguageCode): ReadonlySet<string> {
  return new Set(Object.values(commandTableFor(language)).flat().map((name) => name.toLowerCase()));
}

export function languageFor(language: LanguageCode): Language {
  return { code: language, names: commandTableFor(language), words: languageWordsFor(language) };
}
