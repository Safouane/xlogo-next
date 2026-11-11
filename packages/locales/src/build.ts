// SPDX-License-Identifier: Apache-2.0
import capturedWords from '../../../test-data/XLogo-Next-Reference-Data/language-words.json';
import provenance from '../../../test-data/XLogo-Next-Reference-Data/provenance.json';
import { englishAdditions, returnsWord } from './additions';

/** The 10 command and interface languages of specification section 10.1. */
export const languageCodes = ['ar', 'ca', 'de', 'el', 'en', 'es', 'fr', 'hu', 'it', 'pt-BR'] as const;
export type LanguageCode = (typeof languageCodes)[number];

/**
 * XLogo-Next always starts in French, whatever the system's language
 * (decided 2026-11-11). The other languages are an explicit choice.
 */
export const DEFAULT_LANGUAGE: LanguageCode = 'fr';

export type NameTable = Readonly<Record<string, readonly string[]>>;

/** The captured data names Brazilian Portuguese `pt`. */
export type DataKey = Exclude<LanguageCode, 'pt-BR'> | 'pt';
export const dataKey = (language: LanguageCode): DataKey => (language === 'pt-BR' ? 'pt' : language);

/** Whether a captured table lacks some commands, so that their English names are needed (section 10.2). */
export function needsEnglishNames(language: LanguageCode): boolean {
  const entry = (provenance.languages as Record<string, { without_a_name: readonly string[] }>)[dataKey(language)];
  return language !== 'en' && (entry?.without_a_name.length ?? 0) > 0;
}

/**
 * A language's command names, keyed by longest English name. The captured
 * table is used as it is. A command it does not name uses its English names
 * (section 10.2), except an English name the language already uses for
 * something else. English also gains the four named comparisons of 6.8, which
 * other languages without them take in English too.
 */
export function completeTable(language: LanguageCode, captured: NameTable, english: NameTable | undefined): NameTable {
  const own: NameTable = language === 'en' ? { ...captured, ...englishAdditions } : captured;
  const used = new Set(Object.values(own).flat().map((name) => name.toLowerCase()));
  const complete: Record<string, readonly string[]> = { ...own };
  const fallback: NameTable = { ...(english ?? {}), ...englishAdditions };
  for (const [key, names] of Object.entries(fallback)) {
    if (complete[key]) continue;
    const free = names.filter((name) => !used.has(name.toLowerCase()));
    if (free.length > 0) complete[key] = free;
  }
  return complete;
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
export interface Language {
  readonly code: LanguageCode;
  readonly names: NameTable;
  readonly words: LanguageWords;
}

/** Every name, including aliases, in lower case, for syntax highlighting. */
export function commandNamesOf(names: NameTable): ReadonlySet<string> {
  return new Set(Object.values(names).flat().map((name) => name.toLowerCase()));
}
