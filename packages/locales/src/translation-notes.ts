// SPDX-License-Identifier: Apache-2.0
import type { LanguageCode } from './build';
import { englishStrings } from './ui';

/**
 * Translation review notes recorded for a language: the initial translation
 * of each interface string and any flagged review comments. The Translate
 * editor shows flagged strings first and loads notes only when opened.
 */
export interface TranslationNotes {
  /** The initial translation of each key, before project corrections. */
  readonly baseline: Readonly<Record<string, string>>;
  /** Keys flagged for review, with the reviewer's note in English. */
  readonly flagged: Readonly<Record<string, string>>;
}

const states: Readonly<Record<Exclude<LanguageCode, 'en'>, () => Promise<{ default: unknown }>>> = {
  ar: () => import('../ui/translation-state/ar.json'),
  ca: () => import('../ui/translation-state/ca.json'),
  de: () => import('../ui/translation-state/de.json'),
  el: () => import('../ui/translation-state/el.json'),
  es: () => import('../ui/translation-state/es.json'),
  fr: () => import('../ui/translation-state/fr.json'),
  hu: () => import('../ui/translation-state/hu.json'),
  it: () => import('../ui/translation-state/it.json'),
  'pt-BR': () => import('../ui/translation-state/pt-BR.json'),
};

export async function loadTranslationNotes(language: LanguageCode): Promise<TranslationNotes> {
  if (language === 'en') return { baseline: {}, flagged: {} };
  const state = (await states[language]()).default as { entries?: Record<string, { text: string; meaningCheck?: string }> };
  const baseline: Record<string, string> = {};
  const flagged: Record<string, string> = {};
  for (const [key, entry] of Object.entries(state.entries ?? {})) {
    baseline[key] = entry.text;
    if (isRealNote(entry.meaningCheck, (englishStrings as Record<string, string>)[key])) flagged[key] = entry.meaningCheck;
  }
  return { baseline, flagged };
}

/**
 * Whether a review note contains meaningful text rather than empty braces
 * or a verbatim copy of the English source string.
 */
export function isRealNote(note: unknown, english: string | undefined): note is string {
  // Words, not only braces or punctuation: one note was the text "{}".
  return typeof note === 'string' && /\p{L}{3}/u.test(note) && note.trim() !== english?.trim();
}
