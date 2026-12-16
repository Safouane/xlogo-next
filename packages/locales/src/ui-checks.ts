// SPDX-License-Identifier: Apache-2.0
import context from '../ui/context.json';
import type { LanguageCode } from './build';
import { argumentNames, type Message, type MessagePart, parseMessage, pluralCases } from './message-format';
import { englishStrings, type UiKey } from './ui';

/**
 * Automated checks for interface translations: every key known, valid ICU,
 * placeholders kept, every plural category the language needs, length limits,
 * and no English left in Arabic or Greek. The tests run them on all committed
 * translation files.
 */

export interface TranslationProblem {
  readonly key: string;
  readonly problem: string;
}

interface KeyContext {
  readonly note?: string;
  readonly max?: number;
}

export const keyContext = (key: UiKey): KeyContext => ((context as Record<string, KeyContext | string>)[key] as KeyContext | undefined) ?? {};

const COMMAND_PLACEHOLDER = /\{\{prim:[^}]+\}\}/g;

/** The words a reader sees in a message: its text, without ICU syntax or placeholders. */
function visibleText(message: Message): string {
  let text = '';
  const visit = (parts: readonly MessagePart[]): void => {
    for (const part of parts) {
      if (typeof part === 'string') text += ` ${part}`;
      else if (part.kind === 'plural' || part.kind === 'select') for (const inner of Object.values(part.cases)) visit(inner);
    }
  };
  visit(message);
  return text;
}

/**
 * The most characters a reader can see: plain text, each placeholder as
 * written, and the longest case of each plural or select. ICU syntax does
 * not count against a length limit.
 */
function visibleLength(parts: readonly MessagePart[]): number {
  let length = 0;
  for (const part of parts) {
    if (typeof part === 'string') length += [...part].length;
    else if (part.kind === 'argument') length += part.name.length + 2;
    else if (part.kind === 'pound') length += 3;
    else length += Math.max(...Object.values(part.cases).map(visibleLength));
  }
  return length;
}

/**
 * Latin letters in what a reader sees, ignoring product names, key names,
 * units, and file-format names in capitals such as PNG or HTML.
 */
function latinWords(message: Message): string[] {
  return latinWordsIn(visibleText(message));
}

/** Latin words in plain text, as for an interface string; `allowed` words are names that stay as they are. */
export function latinWordsIn(text: string, allowed: readonly string[] = []): string[] {
  const kept = new Set(allowed.map((word) => word.toLowerCase()));
  const cleaned = text
    .replace(/\{\{[a-z]+:[^}]+\}\}/g, '')
    .replace(/Apache License, Version 2\.0|XLogo-Next|XLogo|Loïc Le Coq|LICENSE\.txt|Apache|Windows|Logo|STOP|Alt\+[A-Z]|\bOK\b|\bms\b|\b(?:Enter|Shift|Ctrl|Alt|Esc|Tab)\b/g, '')
    .replace(/\b[A-Z]{2,5}\b/g, '');
  return (cleaned.match(/[A-Za-z]{3,}/g) ?? []).filter((word) => !kept.has(word.toLowerCase()));
}

/**
 * Whether exact cases stand in for a plural category: Arabic `zero` holds
 * only 0, so `=0` covers it. Whole numbers up to 1000 are tested; a
 * category with any number outside the exact cases is not covered.
 */
function coveredExactly(rules: Intl.PluralRules, category: string, cases: ReadonlySet<string>): boolean {
  const exact = new Set([...cases].filter((name) => /^=\d+$/.test(name)).map((name) => Number(name.slice(1))));
  if (exact.size === 0) return false;
  let members = 0;
  for (let n = 0; n <= 1000; n++) {
    if (rules.select(n) !== category) continue;
    if (!exact.has(n)) return false;
    members++;
  }
  return members > 0;
}

const PLURAL_ORDER = ['zero', 'one', 'two', 'few', 'many', 'other'] as const;

export function checkTranslation(language: LanguageCode, strings: Readonly<Record<string, string>>): TranslationProblem[] {
  const problems: TranslationProblem[] = [];
  const rules = new Intl.PluralRules(language);
  const needed = [...rules.resolvedOptions().pluralCategories].sort(
    (a, b) => PLURAL_ORDER.indexOf(a as (typeof PLURAL_ORDER)[number]) - PLURAL_ORDER.indexOf(b as (typeof PLURAL_ORDER)[number]),
  );
  for (const [key, text] of Object.entries(strings)) {
    const englishText = (englishStrings as Record<string, string>)[key];
    if (englishText === undefined) {
      problems.push({ key, problem: 'not an English key' });
      continue;
    }
    let message: Message;
    try {
      message = parseMessage(text);
    } catch (error) {
      problems.push({ key, problem: `invalid ICU: ${error instanceof Error ? error.message : String(error)}` });
      continue;
    }
    const english = parseMessage(englishText);
    const expected = [...argumentNames(english)].sort().join(',');
    const actual = [...argumentNames(message)].sort().join(',');
    if (expected !== actual) problems.push({ key, problem: `placeholders {${actual}} instead of {${expected}}` });
    const expectedCommands = (englishText.match(COMMAND_PLACEHOLDER) ?? []).sort().join(' ');
    const actualCommands = (text.match(COMMAND_PLACEHOLDER) ?? []).sort().join(' ');
    if (expectedCommands !== actualCommands) problems.push({ key, problem: `command placeholders ${actualCommands} instead of ${expectedCommands}` });
    for (const [name, cases] of pluralCases(message)) {
      const missing = needed.filter((category) => !cases.has(category) && !coveredExactly(rules, category, cases));
      if (missing.length > 0) problems.push({ key, problem: `plural {${name}} lacks ${missing.join(', ')}` });
    }
    // A menu entry ending in "…" opens a dialog; the translation must say so too.
    if (englishText.endsWith('…') && !/(…|\.\.\.)$/.test(text.trim())) problems.push({ key, problem: 'lost the closing "…"' });
    const max = keyContext(key as UiKey).max;
    const length = visibleLength(message);
    if (max !== undefined && length > max) problems.push({ key, problem: `${length} characters, limit ${max}` });
    if ((language === 'ar' || language === 'el') && latinWords(message).length > 0) {
      problems.push({ key, problem: `English left: ${latinWords(message).join(' ')}` });
    }
  }
  return problems;
}

/** The English keys a language does not translate yet. */
export function missingKeys(strings: Readonly<Record<string, string>>): UiKey[] {
  return (Object.keys(englishStrings) as UiKey[]).filter((key) => !(key in strings));
}
