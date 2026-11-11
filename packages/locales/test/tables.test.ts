// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { coreCommands } from '../../core/src/index';
import { allCommandNames, commandTableFor, languageCodes, languageWordsFor } from '../src/all';
import { DEFAULT_LANGUAGE, loadLanguage } from '../src/index';

const root = join(import.meta.dirname, '../../../test-data/XLogo-Next-Reference-Data');
const load = (relative: string): unknown => JSON.parse(readFileSync(join(root, relative), 'utf8'));
const languages = ['ar', 'ca', 'de', 'el', 'en', 'es', 'fr', 'hu', 'it', 'pt'];

describe('captured reference data', () => {
  const provenance = load('provenance.json') as { languages: Record<string, { commands: number }> };

  it.each(languages)('has a complete command table for %s', (language) => {
    const table = load(`commands/${language}.json`) as Record<string, string[]>;
    expect(Object.keys(table)).toHaveLength(provenance.languages[language]!.commands);
    for (const aliases of Object.values(table)) expect(aliases.length).toBeGreaterThan(0);
  });

  it('has language words for all ten languages', () => {
    const words = load('language-words.json') as Record<string, { to: string; end: string }>;
    expect(Object.keys(words).sort()).toEqual(languages);
    for (const language of languages) {
      expect(words[language]!.to).toBeTruthy();
      expect(words[language]!.end).toBeTruthy();
    }
  });

  it.each(languageCodes)('names every engine command in %s, with English names where none was captured', (language) => {
    const table = commandTableFor(language);
    for (const command of coreCommands) expect(table[command.key], command.key).toBeDefined();
  });

  it('adds the four named comparisons of 6.8 to English only as additions', () => {
    const table = commandTableFor('en');
    expect(table['greater?']).toEqual(['greater?', 'greaterp']);
    expect(table['lessorequal?']).toEqual(['lessorequal?', 'lessorequalp']);
    expect(commandTableFor('fr')['greater?']).toEqual(['sup?']);
    const captured = load('commands/en.json') as Record<string, string[]>;
    expect(captured['greater?']).toBeUndefined();
  });

  it('gives German its missing commands under their English names', () => {
    expect(commandTableFor('de').modulo).toEqual(['mod', 'modulo']);
    expect(commandTableFor('de').repeatwhile).toBeDefined();
  });

  it('keeps the captured table where a language names a command', () => {
    for (const language of languageCodes) {
      const captured = load(`commands/${language === 'pt-BR' ? 'pt' : language}.json`) as Record<string, string[]>;
      const table = commandTableFor(language);
      for (const [key, names] of Object.entries(captured)) expect(table[key]).toEqual(names);
    }
  });

  it('has the words for to, end, true, false and returns in every language', () => {
    for (const language of languageCodes) {
      const words = languageWordsFor(language);
      for (const word of [words.to, words.end, words.true, words.false, words.returns]) expect(word).toBeTruthy();
    }
  });

  it('exposes aliases in lower case for highlighting', () => {
    const names = allCommandNames('en');
    expect(names.has('fd')).toBe(true);
    expect(names.has('forward')).toBe(true);
  });
});

describe('loading one language at a time', () => {
  it.each(languageCodes)('gives %s the same table as loading every language', async (language) => {
    const loaded = await loadLanguage(language);
    expect(loaded.names).toEqual(commandTableFor(language));
    expect(loaded.words).toEqual(languageWordsFor(language));
  });

  it('starts in French', () => {
    expect(DEFAULT_LANGUAGE).toBe('fr');
  });
});
