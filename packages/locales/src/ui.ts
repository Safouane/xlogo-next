// SPDX-License-Identifier: Apache-2.0
import english from '../ui/en.json';
import type { LanguageCode, NameTable } from './build';
import { formatMessage, type Message, type MessageValues, parseMessage } from './message-format';

/**
 * The interface text (section 10). English is written by hand in
 * `ui/en.json`; the other languages are generated at build time by
 * `tools/translate` into `ui/<language>.json`. A key a language lacks shows
 * in English. Only the active language is loaded.
 */
export type UiKey = keyof typeof english;
export type UiStrings = Readonly<Partial<Record<UiKey, string>>>;

export const englishStrings: Readonly<Record<UiKey, string>> = english;

const translations: Readonly<Record<Exclude<LanguageCode, 'en'>, () => Promise<{ default: UiStrings }>>> = {
  ar: () => import('../ui/ar.json'),
  ca: () => import('../ui/ca.json'),
  de: () => import('../ui/de.json'),
  el: () => import('../ui/el.json'),
  es: () => import('../ui/es.json'),
  fr: () => import('../ui/fr.json'),
  hu: () => import('../ui/hu.json'),
  it: () => import('../ui/it.json'),
  'pt-BR': () => import('../ui/pt-BR.json'),
};

/** Each language's own name, shown wherever a language is chosen (section 7.1). */
export const nativeLanguageNames: Readonly<Record<LanguageCode, string>> = {
  ar: 'العربية',
  ca: 'Català',
  de: 'Deutsch',
  el: 'Ελληνικά',
  en: 'English',
  es: 'Español',
  fr: 'Français',
  hu: 'Magyar',
  it: 'Italiano',
  'pt-BR': 'Português (Brasil)',
};

export const textDirection = (language: LanguageCode): 'ltr' | 'rtl' => (language === 'ar' ? 'rtl' : 'ltr');

/** `{{prim:turtle.forward}}` in a text names a command; it shows as the command's name in the active language. */
const COMMAND_PLACEHOLDER = /\{\{prim:(?:[a-z0-9]+\.)?([^}]+)\}\}/g;

export interface Translator {
  (key: UiKey, values?: MessageValues): string;
  readonly language: LanguageCode;
  readonly direction: 'ltr' | 'rtl';
}

export function createTranslator(language: LanguageCode, strings: UiStrings, commands: NameTable): Translator {
  const parsed = new Map<UiKey, Message>();
  const plurals = new Intl.PluralRules(language);
  const translate = (key: UiKey, values: MessageValues = {}): string => {
    let message = parsed.get(key);
    if (!message) {
      // A command shows by its longest name, which is its full name rather than an abbreviation.
      const fullName = (name: string): string => (commands[name] ?? [name]).reduce((longest, alias) => (alias.length > longest.length ? alias : longest), '');
      const text = (strings[key] ?? englishStrings[key] ?? key).replace(COMMAND_PLACEHOLDER, (_all, name: string) => fullName(name));
      try {
        message = parseMessage(text);
      } catch {
        message = [text];
      }
      parsed.set(key, message);
    }
    return formatMessage(message, values, language, plurals);
  };
  return Object.assign(translate, { language, direction: textDirection(language) });
}

/** Loads one language's interface text. */
export async function loadUiStrings(language: LanguageCode): Promise<UiStrings> {
  return language === 'en' ? englishStrings : (await translations[language]()).default;
}
