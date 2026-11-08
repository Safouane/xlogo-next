// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { milestoneCommands } from '../../core/src/index';
import { allCommandNames, commandTableFor } from '../src/index';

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

  it('names every milestone command in the English table', () => {
    const table = commandTableFor('en');
    for (const command of milestoneCommands) expect(table[command.key], command.key).toBeDefined();
  });

  it('exposes aliases in lower case for highlighting', () => {
    const names = allCommandNames('en');
    expect(names.has('fd')).toBe(true);
    expect(names.has('forward')).toBe(true);
  });
});
