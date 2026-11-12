// SPDX-License-Identifier: Apache-2.0
import { languageCodes, type LanguageCode, languageFor } from './all';
import type { Language } from './build';
import { translateProgram } from './code-translator';
import { type Block, type Inline, type Manual, type ManualGroup, parsePage, type Placeholder, type SourceBlock, type SourceInline, type SourcePage } from './manual';

/**
 * Builds the manual for each language from the English sources (section
 * 10.4): command placeholders become the language's command names, and Logo
 * code, in samples and in inline code, goes through the Code Translator.
 * The prose stays English until its translation exists (step 3 of the
 * manual plan). Used by `tools/manual` and by the tests.
 */

export interface ReferenceSource {
  readonly groups: readonly {
    readonly section: string;
    readonly title: string;
    readonly commands: readonly { readonly key: string; readonly inputs: string; readonly outputs: boolean; readonly behaviour: string; readonly example?: string }[];
  }[];
}

export class ManualProblem extends Error {}

const english = languageFor('en');
/** English command names, in lower case, to their keys. */
const englishKeys = new Map(Object.entries(english.names).flatMap(([key, names]) => names.map((name) => [name.toLowerCase(), key] as const)));

function resolvePlaceholder(placeholder: Placeholder, target: Language): string {
  if (placeholder.kind === 'word') {
    const word = (target.words as unknown as Record<string, unknown>)[placeholder.name];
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
        return { t: 'cmd', v: resolvePlaceholder(run.v, target) };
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

export function buildManual(language: LanguageCode, pages: readonly SourcePage[], reference: ReferenceSource): Manual {
  const target = languageFor(language);
  const groups: ManualGroup[] = reference.groups.map((group) => ({
    section: group.section,
    title: group.title,
    commands: group.commands.map((command) => ({
      key: command.key,
      names: [...(target.names[command.key] ?? [command.key])].sort((a, b) => b.length - a.length),
      inputs: command.inputs,
      outputs: command.outputs,
      behaviour: resolveInline(parseBehaviour(command.behaviour), target),
      ...(command.example ? { example: translateProgram(command.example, english, target) } : {}),
    })),
  }));
  return {
    language,
    englishText: language !== 'en',
    pages: pages.map((page) => ({ id: page.id, part: page.part, order: page.order, title: page.title, blocks: page.blocks.map((block) => resolveBlock(block, target)) })),
    reference: groups,
  };
}

function parseBehaviour(text: string): SourceInline[] {
  // The behaviour column is plain text with inline code; reuse the page reader's inline rules.
  return parsePage(`---\nid: x\n---\n${text}\n`).blocks.flatMap((block) => ('v' in block && Array.isArray(block.v) ? block.v : []));
}

export const MANUAL_LANGUAGES = languageCodes;
