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
import capturedWords from '../../../test-data/XLogo-Next-Reference-Data/language-words.json';
import { englishAdditions, returnsWord } from './additions';

/** The 10 command and interface languages of specification section 10.1. */
export const languageCodes = ['ar', 'ca', 'de', 'el', 'en', 'es', 'fr', 'hu', 'it', 'pt-BR'] as const;
export type LanguageCode = (typeof languageCodes)[number];

export type NameTable = Readonly<Record<string, readonly string[]>>;

/** The captured data names Brazilian Portuguese `pt`. */
type DataKey = Exclude<LanguageCode, 'pt-BR'> | 'pt';
const dataKey = (language: LanguageCode): DataKey => (language === 'pt-BR' ? 'pt' : language);

const captured: Readonly<Record<DataKey, NameTable>> = { ar, ca, de, el, en, es, fr, hu, it, pt };

const english: NameTable = { ...en, ...englishAdditions };

const tables = new Map<LanguageCode, NameTable>();

/**
 * A language's command names, keyed by longest English name. The captured
 * table is used as it is. A command it does not name uses its English names
 * (section 10.2), except an English name the language already uses for
 * something else. English also gains the four named comparisons of 6.8.
 */
export function commandTableFor(language: LanguageCode): NameTable {
  let table = tables.get(language);
  if (table) return table;
  const own = language === 'en' ? english : captured[dataKey(language)];
  const used = new Set(Object.values(own).flat().map((name) => name.toLowerCase()));
  const complete: Record<string, readonly string[]> = { ...own };
  for (const [key, names] of Object.entries(english)) {
    if (complete[key]) continue;
    const free = names.filter((name) => !used.has(name.toLowerCase()));
    if (free.length > 0) complete[key] = free;
  }
  table = complete;
  tables.set(language, table);
  return table;
}

/** Every name, including aliases, for syntax highlighting. */
export function allCommandNames(language: LanguageCode): ReadonlySet<string> {
  return new Set(Object.values(commandTableFor(language)).flat().map((name) => name.toLowerCase()));
}

export interface LanguageWords {
  readonly to: string;
  readonly end: string;
  readonly true: string;
  readonly false: string;
  readonly mainCommandLabel: string;
  /** The word `trace` prints for "returns". */
  readonly returns: string;
  readonly notes: Readonly<Record<string, string>>;
  readonly styles: Readonly<Record<string, string>>;
}

export function languageWordsFor(language: LanguageCode): LanguageWords {
  const words = capturedWords[dataKey(language)];
  return { ...words, returns: returnsWord(language) };
}

/** Everything the engine needs to run programs in one language. */
export function languageFor(language: LanguageCode): { code: LanguageCode; names: NameTable; words: LanguageWords } {
  return { code: language, names: commandTableFor(language), words: languageWordsFor(language) };
}
