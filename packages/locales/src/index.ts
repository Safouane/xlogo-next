// SPDX-License-Identifier: Apache-2.0
import english from '../../../test-data/XLogo-Next-Reference-Data/commands/en.json';

export type NameTable = Readonly<Record<string, readonly string[]>>;

/**
 * Milestone one runs in English only, so only that table is bundled. The other
 * nine captured tables are validated in the tests and join the application
 * with the core language.
 */
export function commandTableFor(language: 'en'): NameTable {
  if (language !== 'en') throw new Error(`No command table bundled for ${String(language)}`);
  return english;
}

/** Every name, including aliases, for syntax highlighting. */
export function allCommandNames(language: 'en'): ReadonlySet<string> {
  return new Set(Object.values(commandTableFor(language)).flat().map((name) => name.toLowerCase()));
}
