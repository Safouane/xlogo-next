// SPDX-License-Identifier: Apache-2.0
import type { LanguageCode } from './build';
import { englishStrings } from './ui';

/**
 * What the translation pipeline recorded for a language (section 10.4): the
 * machine translation of each interface string and what its back-translation
 * flagged. The Translate editor shows flagged strings first (decision M6).
 * Loaded only when the editor opens.
 */
export interface TranslationNotes {
  /** The machine translation of each key, before the project's corrections. */
  readonly machine: Readonly<Record<string, string>>;
  /** Keys whose back-translation suggested a change of meaning, with the reviewer's note in English. */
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
  if (language === 'en') return { machine: {}, flagged: {} };
  const state = (await states[language]()).default as { entries?: Record<string, { text: string; meaningCheck?: string }> };
  const machine: Record<string, string> = {};
  const flagged: Record<string, string> = {};
  for (const [key, entry] of Object.entries(state.entries ?? {})) {
    machine[key] = entry.text;
    if (isRealNote(entry.meaningCheck, (englishStrings as Record<string, string>)[key])) flagged[key] = entry.meaningCheck;
  }
  return { machine, flagged };
}

/**
 * Whether a back-translation note says something: the model sometimes
 * answered with an empty object, or with the English text itself, for a
 * string it found correct.
 */
export function isRealNote(note: unknown, english: string | undefined): note is string {
  // Words, not only braces or punctuation: one note was the text "{}".
  return typeof note === 'string' && /\p{L}{3}/u.test(note) && note.trim() !== english?.trim();
}
