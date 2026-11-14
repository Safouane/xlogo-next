// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { languageCodes } from '../src/build';
import { formatMessage, MessageSyntaxError, parseMessage } from '../src/message-format';
import { isRealNote, loadTranslationNotes } from '../src/translation-notes';
import { checkTranslation, keyContext } from '../src/ui-checks';
import { createTranslator, englishStrings, loadUiStrings, nativeLanguageNames, type UiKey } from '../src/ui';

const format = (text: string, values: Record<string, string | number> = {}, locale = 'en'): string => formatMessage(parseMessage(text), values, locale);

describe('message format', () => {
  it('fills simple arguments', () => {
    expect(format('Run the main command: {command}', { command: 'carre 50' })).toBe('Run the main command: carre 50');
  });

  it('chooses plural cases with the language rules and #', () => {
    const text = '{count, plural, =0 {nothing} one {# instruction} other {# instructions}}';
    expect(format(text, { count: 0 })).toBe('nothing');
    expect(format(text, { count: 1 })).toBe('1 instruction');
    expect(format(text, { count: 1234 })).toBe('1,234 instructions');
    expect(format('{n, plural, one {# objet} other {# objets}}', { n: 1.5 }, 'fr')).toBe('1,5 objet');
  });

  it('chooses select cases, with other as the fallback', () => {
    const text = '{theme, select, dark {night} other {day}}';
    expect(format(text, { theme: 'dark' })).toBe('night');
    expect(format(text, { theme: 'light' })).toBe('day');
  });

  it('quotes the ICU way and leaves typographic apostrophes alone', () => {
    expect(format("It''s {name}", { name: 'here' })).toBe("It's here");
    expect(format("Type '{'braces'}'")).toBe('Type {braces}');
    expect(format('l’éditeur')).toBe('l’éditeur');
    expect(format("aujourd'hui")).toBe("aujourd'hui");
  });

  it('shows a missing argument as its name', () => {
    expect(format('Version {version}')).toBe('Version {version}');
  });

  it.each(['{count, plural, one {#}}', '{a, number}', 'a } b', '{oops', '{n, plural, lots {x} other {y}}'])('refuses %s', (text) => {
    expect(() => parseMessage(text)).toThrow(MessageSyntaxError);
  });
});

describe('interface text', () => {
  it('parses every English message and gives every key a note', () => {
    for (const [key, text] of Object.entries(englishStrings)) {
      expect(() => parseMessage(text), key).not.toThrow();
      expect(keyContext(key as UiKey).note, key).toBeTruthy();
    }
  });

  it('keeps English within its own length limits', () => {
    expect(checkTranslation('en', englishStrings)).toEqual([]);
  });

  it.each(languageCodes.filter((code) => code !== 'en'))('has a valid translation file for %s', async (language) => {
    const raw = JSON.parse(readFileSync(join(import.meta.dirname, `../ui/${language}.json`), 'utf8')) as Record<string, string>;
    expect(checkTranslation(language, raw)).toEqual([]);
    expect(await loadUiStrings(language)).toEqual(raw);
  });

  it('falls back to English and fills command names from the active table', () => {
    const t = createTranslator('fr', { 'toolbar.play': 'Lancer' }, { forward: ['avance', 'av'] });
    expect(t('toolbar.play')).toBe('Lancer');
    expect(t('toolbar.zoomIn')).toBe('Zoom in');
    expect(t('status.finished', { count: 2, ms: 15 })).toBe('2 instructions in 15 ms');
    const withCommand = createTranslator('fr', { 'command.placeholder': 'Tapez {{prim:turtle.forward}} 100' } as never, { forward: ['avance', 'av'] });
    expect(withCommand('command.placeholder')).toBe('Tapez avance 100');
  });

  it('marks Arabic right to left and names every language in itself', () => {
    expect(createTranslator('ar', {}, {}).direction).toBe('rtl');
    expect(createTranslator('fr', {}, {}).direction).toBe('ltr');
    expect(Object.keys(nativeLanguageNames).sort()).toEqual([...languageCodes].sort());
  });

  it('reports the problems the translation checks look for', () => {
    const problems = checkTranslation('ar', {
      'toolbar.play.command': 'تشغيل {cmd}',
      'status.finished': '{count, plural, one {# تعليمة} other {# تعليمات}} في {ms} ms',
      'menu.file': 'ملف طويل جدا جدا جدا',
      'menu.edit': 'Edit',
      'unknown.key': 'x',
    });
    const text = problems.map((entry) => `${entry.key}: ${entry.problem}`).join('\n');
    expect(text).toContain('toolbar.play.command: placeholders');
    expect(text).toContain('status.finished: plural {count} lacks zero, two, few, many');
    expect(text).toContain('menu.file: 20 characters, limit 14');
    expect(text).toContain('menu.edit: English left: Edit');
    expect(text).toContain('unknown.key: not an English key');
  });

  it('takes an exact case as a plural category that holds only that number', () => {
    const exactZero = checkTranslation('ar', { 'manual.results': '{count, plural, =0 {لا نتائج} one {نتيجة} two {نتيجتان} few {# نتائج} many {# نتيجة} other {# نتيجة}}' });
    expect(exactZero).toEqual([]);
    // Arabic "one" is only 1, but "few" is 3–10, 103–110 and more: =3 does not cover it.
    const exactThree = checkTranslation('ar', { 'manual.results': '{count, plural, zero {لا نتائج} =1 {نتيجة} two {نتيجتان} =3 {# نتائج} many {# نتيجة} other {# نتيجة}}' });
    expect(exactThree.map((entry) => entry.problem)).toEqual(['plural {count} lacks few']);
  });
});

describe('the notes for the Translate editor (M6)', () => {
  it('keeps only back-translation notes that say something', () => {
    expect(isRealNote('The translation says click, not move.', 'Move them')).toBe(true);
    expect(isRealNote({}, 'Nothing matches')).toBe(false);
    expect(isRealNote('{}', 'Nothing matches')).toBe(false);
    expect(isRealNote('Keep editing', 'Keep editing')).toBe(false);
    expect(isRealNote('  ', 'x')).toBe(false);
  });

  it.each(languageCodes.filter((language) => language !== 'en'))('loads the machine text and real flags in %s', async (language) => {
    const notes = await loadTranslationNotes(language);
    expect(Object.keys(notes.machine).length).toBeGreaterThan(200);
    for (const [key, note] of Object.entries(notes.flagged)) expect(isRealNote(note, englishStrings[key as UiKey])).toBe(true);
  });
});
