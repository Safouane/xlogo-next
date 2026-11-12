// SPDX-License-Identifier: Apache-2.0
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { type InterfaceHost, LogoError, type Rgb, type TextStyle } from '../../core/src/index';
import { session } from '../../core/test/harness';
import { languageCodes } from '../src/all';
import { parseInline, parsePage } from '../src/manual';
import { buildManual, checkLinks, ManualProblem, readPages, type ReferenceSource } from '../src/manual-build';

const docs = join(import.meta.dirname, '../../../docs/manual');
const pages = readPages(readdirSync(join(docs, 'en')).filter((name) => name.endsWith('.md')).map((name) => readFileSync(join(docs, 'en', name), 'utf8')));
const reference = JSON.parse(readFileSync(join(docs, 'reference.json'), 'utf8')) as ReferenceSource;

/**
 * Names that two commands share in a language (item C18, still to be settled
 * by a specifier). A sample using one is reported as ambiguous, which is
 * expected until C18 decides which command runs.
 */
const provenance = JSON.parse(readFileSync(join(import.meta.dirname, '../../../test-data/XLogo-Next-Reference-Data/provenance.json'), 'utf8')) as {
  languages: Record<string, { shared_names: Record<string, string[]> }>;
};
const sharedNames = (language: string): Set<string> =>
  new Set(Object.keys(provenance.languages[language === 'pt-BR' ? 'pt' : language]?.shared_names ?? {}).map((name) => name.toLowerCase()));

/**
 * Runs a sample. An error is allowed only when it is a C18 shared name, or
 * follows from one earlier in the same page, as a variable that `make`
 * could not set. Returns whether the sample ran.
 */
function runSample(run: () => unknown, shared: Set<string>, label: string, afterAmbiguity = false): boolean {
  try {
    run();
    return true;
  } catch (error) {
    const ambiguous = error instanceof LogoError && error.key === 'error.ambiguousName' && shared.has(error.detail.split(':')[0]!.trim().toLowerCase());
    const knock = afterAmbiguity && error instanceof LogoError && (error.key === 'error.undefinedVariable' || error.key === 'error.unknownName');
    if (!ambiguous && !knock) throw new Error(`${label}: ${error instanceof Error ? error.message : String(error)}`);
    return false;
  }
}

/**
 * Commands whose only name in a language is also its word for `to` or `end`:
 * in Arabic, resetall is بداية, the word that starts a procedure. Which one
 * wins is a question for the specifier, as C18 is; their examples are skipped.
 */
function clashingWithWords(language: string, names: Record<string, readonly string[]>, words: { to: string; end: string }): Set<string> {
  const reserved = new Set([words.to.toLowerCase(), words.end.toLowerCase()]);
  return new Set(Object.entries(names).filter(([, aliases]) => aliases.every((alias) => reserved.has(alias.toLowerCase()))).map(([key]) => key));
}

/** An interface that answers at once, so samples that ask or show something can run. */
class QuietInterface implements InterfaceHost {
  private styles: readonly TextStyle[] = [];
  clearText(): void {}
  setTextSize(): void {}
  textSize(): number {
    return 12;
  }
  setTextColor(): void {}
  textColor(): Rgb {
    return [0, 0, 0];
  }
  setTextFont(): void {}
  textFont(): readonly [number, string] {
    return [0, 'Cascadia Mono'];
  }
  setTextStyles(styles: readonly TextStyle[]): void {
    this.styles = styles;
  }
  textStyles(): readonly TextStyle[] {
    return this.styles;
  }
  message(): void {}
  read(): string {
    return 'Ada';
  }
  keyPressed(): boolean {
    return false;
  }
  readKey(): number {
    return 65;
  }
  readMouse(): number {
    return 1;
  }
  mousePosition(): readonly [number, number] {
    return [0, 0];
  }
  mouseUsed(): boolean {
    return false;
  }
  quit(): void {}
  edit(): void {}
  setSeparation(): void {}
  separation(): number {
    return 0.6;
  }
}

describe('the manual sources (8.1)', () => {
  it('reads front matter, headings, lists, samples and inline marks', () => {
    const page = parsePage(['---', 'id: demo', 'part: guide', 'order: 2', 'title: Demo', '---', '## Head', 'Some **bold** and *soft* text with `fd 10`,', 'a {{prim:turtle.forward}} and a [link](#demo).', '', '- one', '- two', '', '```logo', 'repeat 4 [fd 10]', '```'].join('\n'));
    expect(page).toMatchObject({ id: 'demo', part: 'guide', order: 2, title: 'Demo' });
    expect(page.blocks.map((block) => block.t)).toEqual(['h2', 'p', 'ul', 'code']);
    expect(parseInline('a {{short:turtle.forward}} b')).toEqual([
      { t: 'text', v: 'a ' },
      { t: 'ph', v: { kind: 'short', name: 'forward' } },
      { t: 'text', v: ' b' },
    ]);
  });

  it('has lessons and a guide, with links that lead somewhere', () => {
    expect(pages.filter((page) => page.part === 'start').length).toBeGreaterThanOrEqual(8);
    expect(pages.filter((page) => page.part === 'guide').length).toBeGreaterThanOrEqual(4);
    expect(() => checkLinks(pages)).not.toThrow();
  });

  it('documents every command of the English table', () => {
    const documented = new Set(reference.groups.flatMap((group) => group.commands.map((command) => command.key)));
    const table = JSON.parse(readFileSync(join(import.meta.dirname, '../../../test-data/XLogo-Next-Reference-Data/commands/en.json'), 'utf8')) as Record<string, string[]>;
    expect(Object.keys(table).filter((key) => !documented.has(key))).toEqual([]);
  });

  it('refuses a placeholder that names no command', () => {
    const page = parsePage(['---', 'id: bad', '---', 'Use {{prim:turtle.fly}}.'].join('\n'));
    expect(() => buildManual('fr', [page], { groups: [] })).toThrow(ManualProblem);
  });
});

describe('the built manual', () => {
  it.each(languageCodes)('is up to date in %s', (language) => {
    const committed = JSON.parse(readFileSync(join(import.meta.dirname, `../manual/${language}.json`), 'utf8')) as unknown;
    expect(committed).toEqual(JSON.parse(JSON.stringify(buildManual(language, pages, reference))));
  });

  it.each(languageCodes)('has lesson samples that all run in %s', (language) => {
    const manual = buildManual(language, pages, reference);
    const s = session(language);
    s.host.ui = new QuietInterface();
    for (const page of manual.pages) {
      let ambiguity = false;
      for (const block of page.blocks) {
        if (block.t !== 'code') continue;
        // Procedures are defined as the editor would; other samples run as typed.
        const source = block.v.trim();
        const isDefinition = source.toLowerCase().startsWith(`${s.vm.language.words.to.toLowerCase()} `);
        ambiguity = !runSample(() => (isDefinition ? s.vm.defineFromSource(source) : s.run(source)), sharedNames(language), `${page.id}: ${source}`, ambiguity) || ambiguity;
      }
    }
  });

  it.each(languageCodes)('has reference examples that all run in %s', (language) => {
    const manual = buildManual(language, pages, reference);
    const s = session(language);
    s.host.ui = new QuietInterface();
    const skipped = clashingWithWords(language, s.vm.language.names, s.vm.language.words);
    for (const group of manual.reference) {
      for (const command of group.commands) {
        if (!command.example || skipped.has(command.key)) continue;
        // Each example starts from a fresh drawing, as after resetall.
        s.host.resetAll();
        runSample(() => s.run(command.example!), sharedNames(language), `${command.key}: ${command.example}`);
      }
    }
  });
});
