// SPDX-License-Identifier: Apache-2.0
import type { LanguageCode } from './build';

/**
 * The manual (section 8.1): lessons, a guide to the application, and the
 * command reference, built per language by `tools/manual` into
 * `manual/<language>.json`. Only the active language is loaded, and only
 * when the manual opens.
 */

export type Inline =
  | { readonly t: 'text'; readonly v: string }
  /** Logo code, already in the manual's language. */
  | { readonly t: 'code'; readonly v: string }
  /** A command or language word, in the manual's language. */
  | { readonly t: 'cmd'; readonly v: string }
  | { readonly t: 'strong' | 'em'; readonly v: readonly Inline[] }
  /** A link to a page or to the reference, by id. */
  | { readonly t: 'link'; readonly to: string; readonly v: readonly Inline[] };

export type Block =
  | { readonly t: 'h2' | 'h3' | 'p'; readonly v: readonly Inline[] }
  | { readonly t: 'ul' | 'ol'; readonly items: readonly (readonly Inline[])[] }
  /** A Logo sample, already in the manual's language. */
  | { readonly t: 'code'; readonly v: string };

export interface ManualPage {
  readonly id: string;
  /** `start`: the lessons; `guide`: using XLogo-Next. */
  readonly part: 'start' | 'guide';
  readonly order: number;
  readonly title: string;
  readonly blocks: readonly Block[];
  /** True while some of the page's prose is still English; its Logo is converted already. */
  readonly englishText: boolean;
}

export interface ManualCommand {
  readonly key: string;
  /** The command's names in the manual's language, longest first. */
  readonly names: readonly string[];
  readonly inputs: string;
  readonly outputs: boolean;
  readonly behaviour: readonly Inline[];
  readonly example?: string;
}

export interface ManualGroup {
  readonly section: string;
  readonly title: string;
  readonly commands: readonly ManualCommand[];
  /** True while the group's descriptions are still English. */
  readonly englishText: boolean;
}

export interface Manual {
  readonly language: LanguageCode;
  readonly pages: readonly ManualPage[];
  readonly reference: readonly ManualGroup[];
}

const manuals: Readonly<Record<LanguageCode, () => Promise<{ default: unknown }>>> = {
  ar: () => import('../manual/ar.json'),
  ca: () => import('../manual/ca.json'),
  de: () => import('../manual/de.json'),
  el: () => import('../manual/el.json'),
  en: () => import('../manual/en.json'),
  es: () => import('../manual/es.json'),
  fr: () => import('../manual/fr.json'),
  hu: () => import('../manual/hu.json'),
  it: () => import('../manual/it.json'),
  'pt-BR': () => import('../manual/pt-BR.json'),
};

export async function loadManual(language: LanguageCode): Promise<Manual> {
  return (await manuals[language]()).default as Manual;
}

// Reading the English sources.

/**
 * The parts of a `{{...}}` placeholder: `prim` or `short` with an English
 * command name, `word` with a language word, or `ui` with an interface
 * string's key, such as `{{ui:menu.file.save}}`, so that the manual names
 * menus and buttons exactly as the interface does.
 */
export interface Placeholder {
  readonly kind: 'prim' | 'short' | 'word' | 'ui';
  readonly name: string;
}

/** An inline run before placeholders are resolved. */
export type SourceInline = Exclude<Inline, { t: 'cmd' | 'strong' | 'em' | 'link' }> | { readonly t: 'ph'; readonly v: Placeholder } | {
  readonly t: 'strong' | 'em';
  readonly v: readonly SourceInline[];
} | { readonly t: 'link'; readonly to: string; readonly v: readonly SourceInline[] };

export type SourceBlock =
  | { readonly t: 'h2' | 'h3' | 'p'; readonly v: readonly SourceInline[] }
  | { readonly t: 'ul' | 'ol'; readonly items: readonly (readonly SourceInline[])[] }
  | { readonly t: 'code'; readonly v: string };

export interface SourcePage {
  readonly id: string;
  readonly part: 'start' | 'guide';
  readonly order: number;
  readonly title: string;
  readonly blocks: readonly SourceBlock[];
}

const INLINE = /\{\{(prim|short|word|ui):([^}]+)\}\}|`([^`]+)`|\*\*(.+?)\*\*|\*(.+?)\*|\[([^\]]+)\]\(#([\w-]+)\)/g;

/**
 * The small Markdown subset of the manual: `{{prim:…}}` placeholders, inline
 * code, bold, italic and links to other pages.
 */
export function parseInline(text: string): SourceInline[] {
  const runs: SourceInline[] = [];
  let last = 0;
  for (const match of text.matchAll(INLINE)) {
    if (match.index > last) runs.push({ t: 'text', v: text.slice(last, match.index) });
    const [, kind, name, code, strong, em, linkText, target] = match;
    // A command placeholder may name the command's group, as in {{prim:control.repeat}}.
    if (kind) runs.push({ t: 'ph', v: { kind: kind as Placeholder['kind'], name: kind === 'prim' || kind === 'short' ? name!.replace(/^[a-z0-9]+\./, '') : name! } });
    else if (code !== undefined) runs.push({ t: 'code', v: code });
    else if (strong !== undefined) runs.push({ t: 'strong', v: parseInline(strong) });
    else if (em !== undefined) runs.push({ t: 'em', v: parseInline(em) });
    else runs.push({ t: 'link', to: target!, v: parseInline(linkText!) });
    last = match.index + match[0].length;
  }
  if (last < text.length) runs.push({ t: 'text', v: text.slice(last) });
  return runs;
}

/** A page: front matter (`id`, `part`, `order`, `title`), then headings, paragraphs, lists and ```logo samples. */
export function parsePage(source: string): SourcePage {
  const text = source.replace(/\r\n?/g, '\n');
  const front = /^---\n([\s\S]*?)\n---\n/.exec(text);
  if (!front) throw new Error('A manual page needs front matter');
  const meta = Object.fromEntries(front[1]!.split('\n').map((line) => line.split(/:\s*/, 2) as [string, string]));
  const blocks: SourceBlock[] = [];
  const lines = text.slice(front[0].length).split('\n');
  let paragraph: string[] = [];
  let list: { t: 'ul' | 'ol'; items: SourceInline[][] } | undefined;
  const flush = (): void => {
    if (paragraph.length > 0) blocks.push({ t: 'p', v: parseInline(paragraph.join(' ')) });
    paragraph = [];
    if (list) blocks.push(list);
    list = undefined;
  };
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]!;
    if (line.startsWith('```')) {
      flush();
      const code: string[] = [];
      for (index++; index < lines.length && !lines[index]!.startsWith('```'); index++) code.push(lines[index]!);
      blocks.push({ t: 'code', v: code.join('\n') });
      continue;
    }
    const heading = /^(#{2,3}) (.+)$/.exec(line);
    if (heading) {
      flush();
      blocks.push({ t: heading[1] === '##' ? 'h2' : 'h3', v: parseInline(heading[2]!) });
      continue;
    }
    const item = /^(-|\d+\.) (.+)$/.exec(line);
    if (item) {
      if (paragraph.length > 0) flush();
      const kind = item[1] === '-' ? 'ul' : 'ol';
      if (!list || list.t !== kind) {
        flush();
        list = { t: kind, items: [] };
      }
      list.items.push(parseInline(item[2]!));
      continue;
    }
    if (line.trim() === '') {
      flush();
      continue;
    }
    if (list) flush();
    paragraph.push(line.trim());
  }
  flush();
  const part = meta.part === 'guide' ? 'guide' : 'start';
  return { id: meta.id ?? '', part, order: Number(meta.order ?? 0), title: meta.title ?? '', blocks };
}

/** Plain text of inline runs, for search. */
export function inlineText(runs: readonly Inline[]): string {
  return runs.map((run) => ('v' in run && typeof run.v === 'string' ? run.v : inlineText(run.v as readonly Inline[]))).join('');
}
