// SPDX-License-Identifier: Apache-2.0
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { type InterfaceHost, LogoError, type NetHost, type Rgb, type SoundHost, type TextStyle } from '../../core/src/index';
import { session } from '../../core/test/harness';
import { languageCodes } from '../src/all';
import { parseInline, parsePage } from '../src/manual';
import { buildManual, checkLinks, ManualProblem, readPages, type ReferenceSource } from '../src/manual-build';
import { checkSection, type ManualTranslation, pageSections, referenceSection, sectionHash, translatePage } from '../src/manual-sections';

const docs = join(import.meta.dirname, '../../../docs/manual');
const pages = readPages(readdirSync(join(docs, 'en')).filter((name) => name.endsWith('.md')).map((name) => readFileSync(join(docs, 'en', name), 'utf8')));
const reference = JSON.parse(readFileSync(join(docs, 'reference.json'), 'utf8')) as ReferenceSource;
const translationOf = (language: string): ManualTranslation | undefined => {
  const file = join(docs, 'translations', `${language}.json`);
  return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as ManualTranslation) : undefined;
};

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
  showControls(): void {}
  setSeparation(): void {}
  separation(): number {
    return 0.6;
  }
}

/** Sound that plays nothing and returns at once. */
const quietSound: SoundHost = {
  defaultInstrument: () => 0,
  play: () => {},
  playMp3: () => {},
  stopMp3: () => {},
};

/** A network where the other computer answers OK and sends a greeting. */
const quietNet: NetHost = {
  send: () => 'OK',
  execute: () => {},
  chat: () => {},
  listen: () => ({ kind: 'send', from: '192.168.1.20', data: 'hello' }),
};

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

describe('translating the manual by section (10.4)', () => {
  const page = parsePage(
    ['---', 'id: demo', 'title: Demo', '---', 'Start with `fd 10`.', '## First part', 'Use {{prim:turtle.forward}} and [the next](#demo).', '', '- **one**', '- two', '', '```logo', 'repeat 4 [fd 10]', '```', '## Second part', 'Open {{ui:menu.file.open}}.'].join('\n'),
  );

  it('cuts a page at its headings, with inline code as tokens and samples left out', () => {
    const sections = pageSections(page);
    expect(sections.map((section) => section.id)).toEqual(['demo/', 'demo/first-part', 'demo/second-part']);
    expect(sections[0]!.segments).toEqual([
      { kind: 'title', text: 'Demo', codes: [] },
      { kind: 'paragraph', text: 'Start with {{code:1}}.', codes: ['fd 10'] },
    ]);
    expect(sections[1]!.segments.map((segment) => segment.text)).toEqual(['First part', 'Use {{prim:forward}} and [the next](#demo).', '**one**', 'two']);
  });

  it('puts a translation in place and keeps the English where there is none', () => {
    const french: Record<string, string[]> = { 'demo/first-part': ['Première partie', 'Utilise {{prim:forward}} et [la suite](#demo).', '**un**', 'deux'] };
    const { page: translated, english } = translatePage(page, (section) => french[section.id]);
    expect(english).toBe(true);
    expect(translated.title).toBe('Demo');
    expect(translated.blocks[1]).toEqual({ t: 'h2', v: [{ t: 'text', v: 'Première partie' }] });
    expect(translated.blocks[3]).toEqual({ t: 'ul', items: [[{ t: 'strong', v: [{ t: 'text', v: 'un' }] }], [{ t: 'text', v: 'deux' }]] });
    expect(translated.blocks[4]).toEqual(page.blocks[4]);
    expect(translatePage(page, () => undefined).page).toEqual(page);
  });

  it('names interface labels as the interface does', () => {
    const manual = buildManual('fr', [page], { groups: [] }, {
      model: 'm',
      promptVersion: 1,
      date: '',
      sections: Object.fromEntries(pageSections(page).map((section) => [section.id, { sourceHash: sectionHash(section), segments: section.segments.map((segment) => segment.text) }])),
    });
    expect(manual.pages[0]!.englishText).toBe(false);
    expect(manual.pages[0]!.blocks.at(-1)).toEqual({ t: 'p', v: [{ t: 'text', v: 'Open ' }, { t: 'text', v: 'Ouvrir' }, { t: 'text', v: '.' }] });
    const bad = parsePage(['---', 'id: bad', '---', 'See {{ui:menu.nothing}}.'].join('\n'));
    expect(() => buildManual('fr', [bad], { groups: [] })).toThrow(ManualProblem);
  });

  it('refuses translations that lose tokens, links or marks', () => {
    const section = pageSections(page)[1]!;
    expect(checkSection('fr', section, ['Première partie', 'Utilise {{prim:forward}} et [la suite](#demo).', '**un**', 'deux'])).toEqual([]);
    expect(checkSection('fr', section, ['Première partie'])).toEqual(['1 segments instead of 4']);
    // Less emphasis is allowed; an unclosed mark is not.
    expect(checkSection('fr', section, ['Première partie', 'Utilise {{prim:forward}} et [la suite](#demo).', 'un', 'deux'])).toEqual([]);
    const problems = checkSection('fr', section, ['Première partie', 'Utilise avance et [la suite](#autre).', '**un', '`deux`']);
    expect(problems.join('\n')).toMatch(/segment 2: tokens none instead of \{\{prim:forward\}\}/);
    expect(problems.join('\n')).toMatch(/segment 2: links/);
    expect(problems.join('\n')).toMatch(/segment 3: a \*\*bold\*\* or \*italic\* mark is not closed/);
    expect(problems.join('\n')).toMatch(/segment 4: has a backtick/);
  });

  it('finds English left in Arabic, but not input names or kept names', () => {
    const group = referenceSection({ section: '9.9', title: 'Lists', commands: [{ key: 'first', inputs: 'list', outputs: true, behaviour: 'The first item of list.' }] });
    expect(group.segments[1]!.inputs).toEqual(['list']);
    expect(checkSection('ar', group, ['القوائم', 'العنصر الأول من list في XLogo-Next.'])).toEqual([]);
    expect(checkSection('ar', group, ['القوائم', 'The first item من list.'])).toEqual(['segment 2: English left: The, first, item']);
  });

  it.each(languageCodes.filter((language) => language !== 'en'))('has only usable sections in its %s translation', (language) => {
    const translation = translationOf(language);
    if (!translation) return;
    const sections = new Map([...pages.flatMap(pageSections), ...reference.groups.map(referenceSection)].map((section) => [section.id, section]));
    for (const [id, entry] of Object.entries(translation.sections)) {
      const section = sections.get(id);
      expect(section, `${language} ${id} is not a section of the manual`).toBeDefined();
      if (section && entry.sourceHash === sectionHash(section)) expect(checkSection(language, section, entry.segments), `${language} ${id}`).toEqual([]);
    }
  });
});

describe('the built manual', () => {
  it.each(languageCodes)('is up to date in %s', (language) => {
    const committed = JSON.parse(readFileSync(join(import.meta.dirname, `../manual/${language}.json`), 'utf8')) as unknown;
    expect(committed).toEqual(JSON.parse(JSON.stringify(buildManual(language, pages, reference, translationOf(language)))));
  });

  it.each(languageCodes)('has lesson samples that all run in %s', (language) => {
    const manual = buildManual(language, pages, reference, translationOf(language));
    const s = session(language);
    s.host.ui = new QuietInterface();
    s.host.sound = quietSound;
    s.host.net = quietNet;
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
    const manual = buildManual(language, pages, reference, translationOf(language));
    const s = session(language);
    s.host.ui = new QuietInterface();
    s.host.sound = quietSound;
    s.host.net = quietNet;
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
