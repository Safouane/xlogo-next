// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { languageCodes, languageFor, type LanguageCode } from '../../locales/src/index';
import { coreCommands, LogoError, Vm } from '../src/index';
import { session } from './harness';

/** Running programs in each of the 10 languages (sections 3.1, 3.6 and 10.2). */

const root = join(import.meta.dirname, '../../../test-data/XLogo-Next-Reference-Data');
const provenance = JSON.parse(readFileSync(join(root, 'provenance.json'), 'utf8')) as {
  languages: Record<string, { shared_names: Record<string, string[]> }>;
};
const sharedNames = (language: LanguageCode): Record<string, string[]> =>
  provenance.languages[language === 'pt-BR' ? 'pt' : language]!.shared_names;

/** A name for the command that no other command shares, or undefined (item C18). */
function nameFor(language: LanguageCode, key: string): string | undefined {
  const shared = new Set(Object.keys(sharedNames(language)).map((name) => name.toLowerCase()));
  return languageFor(language).names[key]?.find((name) => !shared.has(name.toLowerCase()));
}

describe.each(languageCodes)('%s', (language) => {
  it('builds a command table with every engine command', () => {
    expect(() => new Vm(session().host, coreCommands, languageFor(language))).not.toThrow();
  });

  it('runs a procedure with the language’s to, end, true and command names', () => {
    const { words } = languageFor(language);
    const print = nameFor(language, 'print')!;
    const repeat = nameFor(language, 'repeat')!;
    const sum = nameFor(language, 'sum')!;
    const output = nameFor(language, 'output');
    const ifName = nameFor(language, 'if')!;
    const engine = session(language);
    if (output) {
      engine.run(`${words.to} twice :n\n${output} ${sum} :n :n\n${words.end}\n${print} twice 4`);
      expect(engine.host.lines).toEqual(['8']);
    }
    engine.run(`${repeat} 2 [${print} "a] ${print} 1 = 1 ${ifName} "${words.true} [${print} "yes]`);
    expect(engine.host.lines.slice(-4)).toEqual(['a', 'a', words.true, 'yes']);
  });

  it('refuses the English true word unless it is the language’s own', () => {
    const { words } = languageFor(language);
    if (words.true.toLowerCase() === 'true') return;
    const ifName = nameFor(language, 'if')!;
    expect(session(language).errorOf(`${ifName} "true []`)).toBe('error.wrongType');
  });

  it('reports each name two commands share as ambiguous until C18 is settled', () => {
    const engine = session(language);
    for (const name of Object.keys(sharedNames(language))) {
      const resolution = engine.vm.resolve(name.toLowerCase());
      expect(resolution?.kind, name).toBe('ambiguous');
    }
  });
});

describe('shared names', () => {
  it('raises error.ambiguousName when a shared name runs', () => {
    try {
      session('ca').run('escriu 1');
      expect.unreachable();
    } catch (error) {
      expect((error as LogoError).key).toBe('error.ambiguousName');
      expect((error as LogoError).detail).toContain('print');
    }
  });

  it('leaves Arabic without a usable name for output and make until C18 is settled', () => {
    expect(nameFor('ar', 'output')).toBeUndefined();
    expect(nameFor('ar', 'globalmake')).toBeUndefined();
  });
});

describe('language switching', () => {
  it('changes command names at run time and recompiles', () => {
    const engine = session('en');
    const ecris = nameFor('fr', 'print')!;
    // A body is compiled in the language active when it runs.
    engine.run(`to greet\n${ecris} "hi\nend`);
    expect(engine.errorOf('greet')).toBe('error.unknownName');
    engine.vm.setLanguage(languageFor('fr'));
    engine.run(`${ecris} "salut greet`);
    expect(engine.host.lines.slice(-2)).toEqual(['salut', 'hi']);
    expect(engine.errorOf('print 1')).toBe('error.unknownName');
  });
});

describe('German and Greek commands without a captured name', () => {
  it('use the English name (section 10.2)', () => {
    expect(session('de').value('modulo 7 3')).toBe('1');
    expect(nameFor('el', 'alea')).toBe('alea');
  });
});
