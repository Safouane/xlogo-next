// SPDX-License-Identifier: Apache-2.0
import type { LanguageCode } from './build';
import { parseInline, type SourceInline, type SourcePage } from './manual';
import { latinWordsIn } from './ui-checks';

/**
 * The manual's prose, cut into sections for translation (step 3 of the
 * manual plan, section 10.4). A section is a page's title and opening
 * paragraphs, one `##` heading with everything up to the next, or one group
 * of the command reference. Each is translated as a whole, so the model sees
 * its context, and is hashed, so only new or changed sections are sent again.
 *
 * A section is a list of segments: each heading, paragraph, list item or
 * command description, as Markdown. Logo samples are not segments; the Code
 * Translator converts them. Inline code becomes `{{code:N}}`, so a
 * translation can neither change nor drop it, and a change to the code alone
 * does not need a new translation.
 */

export type SegmentKind = 'title' | 'heading' | 'paragraph' | 'item' | 'group' | 'description';

export interface Segment {
  readonly kind: SegmentKind;
  /** Markdown, with each piece of inline code as `{{code:N}}`, counted from 1. */
  readonly text: string;
  /** The English inline code each `{{code:N}}` stands for. */
  readonly codes: readonly string[];
  /** A command description's input names, which stay as they are. */
  readonly inputs?: readonly string[];
}

export interface Section {
  /** `<page>/<heading>`, `<page>/` for the opening, or `reference/<section>`. */
  readonly id: string;
  readonly title: string;
  readonly segments: readonly Segment[];
}

/** A language's translated sections, in `docs/manual/translations/<language>.json`. */
export interface ManualTranslation {
  model: string;
  promptVersion: number;
  date: string;
  sections: Record<string, TranslatedSection>;
}

export interface TranslatedSection {
  /** The hash of the English section it translates. */
  sourceHash: string;
  segments: string[];
  /** Set when the back-translation suggested a change of meaning. */
  meaningCheck?: string;
}

/** Returns a section's translated segments, or undefined to keep its English. */
export type SectionLookup = (section: Section) => readonly string[] | undefined;

/** A reference group as the manual's sources give it. */
export interface ReferenceGroupSource {
  readonly section: string;
  readonly title: string;
  readonly commands: readonly { readonly key: string; readonly inputs: string; readonly outputs: boolean; readonly behaviour: string; readonly example?: string }[];
}

function toMarkdown(runs: readonly SourceInline[], codes: string[]): string {
  return runs
    .map((run) => {
      switch (run.t) {
        case 'text':
          return run.v;
        case 'ph':
          return `{{${run.v.kind}:${run.v.name}}}`;
        case 'code':
          codes.push(run.v);
          return `{{code:${codes.length}}}`;
        case 'strong':
          return `**${toMarkdown(run.v, codes)}**`;
        case 'em':
          return `*${toMarkdown(run.v, codes)}*`;
        case 'link':
          return `[${toMarkdown(run.v, codes)}](#${run.to})`;
      }
    })
    .join('');
}

function segment(kind: SegmentKind, runs: readonly SourceInline[], inputs?: readonly string[]): Segment {
  const codes: string[] = [];
  const text = toMarkdown(runs, codes);
  return { kind, text, codes, ...(inputs && inputs.length > 0 ? { inputs } : {}) };
}

/** A segment's Markdown read back, with its inline code put back in place. */
export function segmentRuns(text: string, codes: readonly string[]): SourceInline[] {
  return parseInline(text.replace(/\{\{code:(\d+)\}\}/g, (token, number: string) => {
    const code = codes[Number(number) - 1];
    if (code === undefined) throw new Error(`${token} has no code`);
    return `\`${code}\``;
  }));
}

const slug = (text: string): string =>
  text
    .replace(/\{\{[a-z]+:([^}]+)\}\}/g, '$1')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/** A page's sections, in reading order. */
export function pageSections(page: SourcePage): Section[] {
  const sections: { id: string; title: string; segments: Segment[] }[] = [];
  const used = new Set<string>();
  let current = { id: `${page.id}/`, title: page.title, segments: [segment('title', [{ t: 'text', v: page.title }])] };
  sections.push(current);
  for (const block of page.blocks) {
    if (block.t === 'h2') {
      const heading = segment('heading', block.v);
      let id = `${page.id}/${slug(heading.text) || 'section'}`;
      for (let number = 2; used.has(id); number++) id = `${page.id}/${slug(heading.text)}-${number}`;
      used.add(id);
      current = { id, title: page.title, segments: [heading] };
      sections.push(current);
    } else if (block.t === 'h3') current.segments.push(segment('heading', block.v));
    else if (block.t === 'p') current.segments.push(segment('paragraph', block.v));
    else if ('items' in block) for (const item of block.items) current.segments.push(segment('item', item));
  }
  return sections;
}

/** The input names of a command description, such as `list` or `n`. */
const inputNames = (inputs: string): string[] => inputs.match(/[A-Za-z]+/g)?.filter((word) => word !== 'or' && word !== 'to') ?? [];

export function referenceSection(group: ReferenceGroupSource): Section {
  return {
    id: `reference/${group.section}`,
    title: group.title,
    segments: [segment('group', [{ t: 'text', v: group.title }]), ...group.commands.map((command) => segment('description', parseInline(command.behaviour), inputNames(command.inputs)))],
  };
}

/**
 * A page with its translated sections in place of the English ones. Its
 * structure (headings, lists, samples) stays the English page's.
 */
export function translatePage(page: SourcePage, lookup: SectionLookup): { page: SourcePage; english: boolean } {
  const queue: { text: string; codes: readonly string[] }[] = [];
  let english = false;
  for (const section of pageSections(page)) {
    const translated = lookup(section);
    if (!translated) english = true;
    section.segments.forEach((entry, index) => queue.push({ text: translated?.[index] ?? entry.text, codes: entry.codes }));
  }
  const next = (): SourceInline[] => {
    const entry = queue.shift()!;
    return segmentRuns(entry.text, entry.codes);
  };
  const title = queue.shift()!.text;
  const blocks = page.blocks.map((block) => {
    if (block.t === 'code') return block;
    if ('items' in block) return { t: block.t, items: block.items.map(() => next()) };
    return { t: block.t, v: next() };
  });
  return { page: { ...page, title, blocks }, english };
}

/** A reference group's title and descriptions, translated where a translation is current. */
export function translateGroup(group: ReferenceGroupSource, lookup: SectionLookup): { title: string; behaviours: SourceInline[][]; english: boolean } {
  const section = referenceSection(group);
  const translated = lookup(section);
  const texts = section.segments.map((entry, index) => ({ text: translated?.[index] ?? entry.text, codes: entry.codes }));
  return { title: texts[0]!.text, behaviours: texts.slice(1).map((entry) => segmentRuns(entry.text, entry.codes)), english: !translated };
}

/** A short, stable hash of a section's English: its kinds, Markdown and input names, not its code. */
export function sectionHash(section: Section): string {
  const source = JSON.stringify(section.segments.map((entry) => [entry.kind, entry.text, entry.inputs ?? []]));
  // Two 32-bit FNV-1a hashes with different seeds; no Node or DOM API needed.
  const fnv = (seed: number): string => {
    let hash = seed >>> 0;
    for (let index = 0; index < source.length; index++) {
      hash ^= source.charCodeAt(index);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return hash.toString(16).padStart(8, '0');
  };
  return fnv(0x811c9dc5) + fnv(0x2f9be6cc);
}

/** The lookup for a language's translation file: a section counts only while its English is unchanged. */
export function lookupIn(translation: ManualTranslation | undefined): SectionLookup {
  return (section) => {
    const entry = translation?.sections[section.id];
    return entry && entry.sourceHash === sectionHash(section) ? entry.segments : undefined;
  };
}

const tokens = (text: string): string[] => (text.match(/\{\{[a-z]+:[^}]+\}\}/g) ?? []).sort();
const links = (text: string): string[] => (text.match(/\]\(#[\w-]+\)/g) ?? []).sort();
const count = (text: string, pattern: RegExp): number => (text.match(pattern) ?? []).length;
const same = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((value, index) => value === b[index]);

/** Names that stay as they are in every language, in prose. */
export const KEPT_NAMES = ['XLogo-Next', 'XLogo', 'Logo', 'Windows', 'Apache', 'General MIDI'];

/** The words of the kept names, for the check of English left in Arabic or Greek. */
const KEPT_WORDS = KEPT_NAMES.flatMap((name) => name.split(/[^A-Za-z]+/)).filter(Boolean);

/**
 * The automated checks of section 10.4 for one translated section: one
 * translation per segment, every `{{...}}` token and link kept, Markdown
 * marks closed, and no English left in Arabic or Greek.
 * Returns the problems, empty when the translation can be used.
 */
export function checkSection(language: LanguageCode, section: Section, translated: unknown): string[] {
  if (!Array.isArray(translated)) return ['not a list of segments'];
  if (translated.length !== section.segments.length) return [`${translated.length} segments instead of ${section.segments.length}`];
  const problems: string[] = [];
  section.segments.forEach((english, index) => {
    const text: unknown = translated[index];
    const where = `segment ${index + 1}`;
    if (typeof text !== 'string' || text.trim() === '') {
      problems.push(`${where} is empty`);
      return;
    }
    if (!same(tokens(text), tokens(english.text))) problems.push(`${where}: tokens ${tokens(text).join(' ') || 'none'} instead of ${tokens(english.text).join(' ') || 'none'}`);
    if (!same(links(text), links(english.text))) problems.push(`${where}: links ${links(text).join(' ') || 'none'} instead of ${links(english.text).join(' ') || 'none'}`);
    // Marks must pair up, or the text would show stray asterisks. A translation may emphasise a little more or less than the English.
    if (count(text, /\*\*/g) % 2 !== 0 || count(text.replace(/\*\*/g, ''), /\*/g) % 2 !== 0) problems.push(`${where}: a **bold** or *italic* mark is not closed`);
    if (text.includes('`')) problems.push(`${where}: has a backtick; inline code must stay as {{code:N}}`);
    if (/\n/.test(text)) problems.push(`${where}: has a line break`);
    // Text the same as the English, with words in it, was not translated (reference group titles came back so).
    if (language !== 'en' && text.trim() === english.text.trim() && (english.text.replace(/\{\{[^}]+\}\}/g, '').match(/[A-Za-z]{3,}/g) ?? []).length >= 2) {
      problems.push(`${where}: left in English`);
    }
    if (language === 'ar' || language === 'el') {
      const latin = latinWordsIn(text.replace(/\]\(#[\w-]+\)/g, ']'), [...KEPT_WORDS, ...(english.inputs ?? [])]);
      if (latin.length > 0) problems.push(`${where}: English left: ${latin.join(', ')}`);
    }
    if (problems.length === 0) {
      try {
        const runs = segmentRuns(text, english.codes);
        const plain = JSON.stringify(runs.filter((run) => run.t === 'text').map((run) => run.v));
        if (/\{\{|\}\}|\]\(#/.test(plain)) problems.push(`${where}: a token or link is broken`);
      } catch (error) {
        problems.push(`${where}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  });
  return problems;
}
