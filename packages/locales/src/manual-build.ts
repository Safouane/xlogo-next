// SPDX-License-Identifier: Apache-2.0
import ar from '../ui/ar.json';
import ca from '../ui/ca.json';
import de from '../ui/de.json';
import el from '../ui/el.json';
import en from '../ui/en.json';
import es from '../ui/es.json';
import fr from '../ui/fr.json';
import hu from '../ui/hu.json';
import it from '../ui/it.json';
import ptBR from '../ui/pt-BR.json';
import { languageCodes, type LanguageCode, languageFor } from './all';
import type { Language } from './build';
import { translateProgram } from './code-translator';
import { type Block, type Inline, type Manual, type ManualGroup, parsePage, type Placeholder, type SourceBlock, type SourceInline, type SourcePage } from './manual';
import { lookupIn, type ManualTranslation, type ReferenceGroupSource, translateGroup, translatePage } from './manual-sections';

/**
 * Builds the manual for each language from the English sources (section
 * 10.4): the translated prose where its translation is current, command
 * placeholders as the language's command names, interface placeholders as
 * the interface's own words, and Logo code, in samples and in inline code,
 * through the Code Translator. Used by `tools/manual` and by the tests.
 */

export interface ReferenceSource {
  readonly groups: readonly ReferenceGroupSource[];
}

export class ManualProblem extends Error {}

const uiStrings: Readonly<Record<LanguageCode, Readonly<Record<string, string>>>> = { ar, ca, de, el, en, es, fr, hu, it, 'pt-BR': ptBR };

const english = languageFor('en');
/** English command names, in lower case, to their keys. */
const englishKeys = new Map(Object.entries(english.names).flatMap(([key, names]) => names.map((name) => [name.toLowerCase(), key] as const)));

/** What a placeholder shows in a language: a command name, a language word, or an interface label without its closing "…". */
export function resolvePlaceholder(placeholder: Placeholder, target: Language): string {
  if (placeholder.kind === 'ui') {
    const englishLabel = (en as Record<string, string>)[placeholder.name];
    if (englishLabel === undefined || englishLabel.includes('{')) throw new ManualProblem(`{{ui:${placeholder.name}}} is not a plain interface string`);
    return (uiStrings[target.code][placeholder.name] ?? englishLabel).replace(/…$/, '').trim();
  }
  if (placeholder.kind === 'word') {
    // A dotted name reaches into a group of words, as in {{word:styles.bold}}.
    const word = placeholder.name.split('.').reduce<unknown>((group, part) => (group as Record<string, unknown> | undefined)?.[part], target.words);
    if (typeof word !== 'string') throw new ManualProblem(`Unknown language word {{word:${placeholder.name}}}`);
    return word;
  }
  const key = englishKeys.get(placeholder.name.toLowerCase());
  if (!key) throw new ManualProblem(`Unknown command {{${placeholder.kind}:${placeholder.name}}}`);
  if (placeholder.kind === 'short') return target.names[key]!.reduce((a, b) => (b.length < a.length ? b : a));
  return translateProgram(placeholder.name, english, target);
}

function resolveInline(runs: readonly SourceInline[], target: Language): Inline[] {
  return runs.map((run): Inline => {
    switch (run.t) {
      case 'ph':
        return run.v.kind === 'ui' ? { t: 'text', v: resolvePlaceholder(run.v, target) } : { t: 'cmd', v: resolvePlaceholder(run.v, target) };
      case 'code':
        return { t: 'code', v: translateProgram(run.v, english, target) };
      case 'text':
        return run;
      case 'link':
        return { t: 'link', to: run.to, v: resolveInline(run.v, target) };
      default:
        return { t: run.t, v: resolveInline(run.v, target) };
    }
  });
}

function resolveBlock(block: SourceBlock, target: Language): Block {
  if (block.t === 'code') return { t: 'code', v: translateProgram(block.v, english, target) };
  if ('items' in block) return { t: block.t, items: block.items.map((item) => resolveInline(item, target)) };
  return { t: block.t, v: resolveInline(block.v, target) };
}

/** Reads the English pages, sorted: the lessons, then the guide. */
export function readPages(sources: readonly string[]): SourcePage[] {
  const pages = sources.map(parsePage);
  const ids = new Set<string>();
  for (const page of pages) {
    if (!page.id || ids.has(page.id)) throw new ManualProblem(`Missing or repeated page id "${page.id}"`);
    ids.add(page.id);
  }
  return pages.sort((a, b) => (a.part === b.part ? a.order - b.order : a.part === 'start' ? -1 : 1));
}

/** Every link must reach a page or the reference. */
export function checkLinks(pages: readonly SourcePage[]): void {
  const ids = new Set([...pages.map((page) => page.id), 'reference']);
  const visit = (runs: readonly SourceInline[]): void => {
    for (const run of runs) {
      if (run.t === 'link' && !ids.has(run.to)) throw new ManualProblem(`Link to unknown page #${run.to}`);
      if (run.t === 'link' || run.t === 'strong' || run.t === 'em') visit(run.v);
    }
  };
  for (const page of pages) for (const block of page.blocks) {
    if ('items' in block) block.items.forEach(visit);
    else if (block.t !== 'code') visit(block.v);
  }
}

/**
 * The manual in one language. `translation` holds its translated sections;
 * a section without a current translation stays English, and its page or
 * reference group says so.
 */
export function buildManual(language: LanguageCode, pages: readonly SourcePage[], reference: ReferenceSource, translation?: ManualTranslation): Manual {
  const target = languageFor(language);
  const lookup = language === 'en' ? () => undefined : lookupIn(translation);
  const groups: ManualGroup[] = reference.groups.map((group) => {
    const translated = translateGroup(group, lookup);
    return {
      section: group.section,
      title: translated.title,
      commands: group.commands.map((command, index) => ({
        key: command.key,
        names: [...(target.names[command.key] ?? [command.key])].sort((a, b) => b.length - a.length),
        inputs: command.inputs,
        outputs: command.outputs,
        behaviour: resolveInline(translated.behaviours[index]!, target),
        ...(command.example ? { example: translateProgram(command.example, english, target) } : {}),
      })),
      englishText: language !== 'en' && translated.english,
    };
  });
  return {
    language,
    pages: pages.map((source) => {
      const { page, english: untranslated } = translatePage(source, lookup);
      return {
        id: page.id,
        part: page.part,
        order: page.order,
        title: page.title,
        blocks: page.blocks.map((block) => resolveBlock(block, target)),
        englishText: language !== 'en' && untranslated,
      };
    }),
    reference: groups,
  };
}

export const MANUAL_LANGUAGES = languageCodes;
