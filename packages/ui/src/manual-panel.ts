// SPDX-License-Identifier: Apache-2.0
import type { Block, Inline, Manual, ManualCommand, Translator, UiKey } from '@xlogo-next/locales';
import { inlineText } from '@xlogo-next/locales';
import { applyTexts } from './i18n';
import { placeIcons } from './icons';

/** What "Try it" does with an example: a procedure goes to the editor, anything else to the command line. */
export interface ManualActions {
  tryOnCommandLine(code: string): void;
  tryInEditor(code: string): void;
  /** Whether a sample defines a procedure, starting with the language's word for `to`. */
  isDefinition(code: string): boolean;
}

/** Lower case, without accents, for search that ignores both (decision M4). */
export const searchForm = (text: string): string => text.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase();

interface IndexEntry {
  /** A page id, or `reference`. */
  readonly page: string;
  /** The block or command to scroll to. */
  readonly anchor: string;
  readonly title: string;
  readonly text: string;
  readonly searchable: string;
}

const REFERENCE = 'reference';

/**
 * The manual (section 8.1, decisions M3 and M4): a panel over the window
 * with the table of contents, the lessons, the guide and the command
 * reference, searchable in the active language. Loads with the manual only
 * when first opened.
 */
export class ManualPanel {
  private readonly cover: HTMLElement;
  private readonly nav: HTMLElement;
  private readonly content: HTMLElement;
  private readonly search: HTMLInputElement;
  private manual: Manual | undefined;
  private index: IndexEntry[] = [];
  private current = '';
  private returnFocus: HTMLElement | null = null;

  constructor(
    private t: Translator,
    private readonly actions: ManualActions,
  ) {
    this.cover = document.createElement('section');
    this.cover.className = 'panel-cover manual-panel';
    this.cover.hidden = true;
    this.cover.setAttribute('role', 'dialog');
    this.cover.setAttribute('aria-modal', 'true');
    this.cover.setAttribute('aria-labelledby', 'manual-title');
    this.cover.innerHTML = `
      <header class="panel-header">
        <h2 id="manual-title" data-text="manual.title"></h2>
        <input class="manual-search" type="search" data-placeholder="manual.search" data-label="manual.search" />
        <span class="spacer"></span>
        <button class="tool" type="button" data-action="close" data-title="manual.close"><span data-icon="close"></span></button>
      </header>
      <div class="manual-body">
        <nav class="manual-nav" data-label="manual.contents"></nav>
        <article class="manual-content" tabindex="-1"></article>
      </div>`;
    this.nav = this.cover.querySelector('.manual-nav')!;
    this.content = this.cover.querySelector('.manual-content')!;
    this.search = this.cover.querySelector('.manual-search')!;
    this.cover.querySelector('[data-action="close"]')!.addEventListener('click', () => this.close());
    this.cover.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (this.search.value) {
          this.search.value = '';
          this.show(this.current);
        } else this.close();
      }
    });
    this.search.addEventListener('input', () => {
      if (this.search.value.trim()) this.showResults(this.search.value);
      else this.show(this.current);
    });
    this.cover.addEventListener('click', (event) => {
      const link = (event.target as HTMLElement).closest<HTMLElement>('[data-to]');
      if (!link) return;
      event.preventDefault();
      this.search.value = '';
      this.show(link.dataset.to!, link.dataset.anchor);
    });
    document.body.append(this.cover);
    placeIcons(this.cover);
    applyTexts(this.cover, t);
  }

  get isOpen(): boolean {
    return !this.cover.hidden;
  }

  /** A new language: its manual replaces the current one. */
  setManual(t: Translator, manual: Manual): void {
    this.t = t;
    this.manual = manual;
    this.index = buildIndex(manual, t);
    applyTexts(this.cover, t);
    this.renderNav();
    if (this.isOpen) this.show(this.current);
  }

  open(page?: string): void {
    if (!this.manual) return;
    if (!this.isOpen) this.returnFocus = document.activeElement as HTMLElement | null;
    this.cover.hidden = false;
    this.show(page ?? (this.current || this.manual.pages[0]!.id));
    this.search.focus();
  }

  close(): void {
    if (!this.isOpen) return;
    this.cover.hidden = true;
    this.returnFocus?.focus();
  }

  private renderNav(): void {
    const manual = this.manual!;
    const section = (title: UiKey, links: [string, string, string?][]): string =>
      `<h3>${escape(this.t(title))}</h3><ul>${links.map(([to, text, anchor]) => `<li><a href="#" data-to="${to}"${anchor ? ` data-anchor="${anchor}"` : ''}>${escape(text)}</a></li>`).join('')}</ul>`;
    const pages = (part: 'start' | 'guide'): [string, string][] => manual.pages.filter((page) => page.part === part).map((page) => [page.id, page.title]);
    this.nav.innerHTML =
      section('manual.lessons', pages('start')) +
      section('manual.guide', pages('guide')) +
      section('manual.reference', manual.reference.map((group) => [REFERENCE, group.title, `group-${group.section}`]));
  }

  /** Shows a page, or the reference, scrolled to an anchor if given. */
  private show(page: string, anchor?: string): void {
    const manual = this.manual!;
    this.current = page;
    for (const link of this.nav.querySelectorAll<HTMLElement>('[data-to]')) {
      link.toggleAttribute('aria-current', link.dataset.to === page && (page !== REFERENCE || link.dataset.anchor === anchor));
    }
    const note = (english: boolean): string => (english ? `<p class="manual-note">${escape(this.t('manual.englishNote'))}</p>` : '');
    if (page === REFERENCE) {
      this.content.innerHTML = `${note(manual.reference.some((group) => group.englishText))}<h1>${escape(this.t('manual.reference'))}</h1>${manual.reference
        .map((group) => `<section id="group-${group.section}"><h2>${escape(group.title)}</h2>${group.commands.map((command) => this.commandHtml(command)).join('')}</section>`)
        .join('')}`;
    } else {
      const found = manual.pages.find((candidate) => candidate.id === page) ?? manual.pages[0]!;
      this.content.innerHTML = `${note(found.englishText)}<h1>${escape(found.title)}</h1>${found.blocks.map((block, index) => this.blockHtml(block, index)).join('')}`;
    }
    this.wireTryIt();
    const target = anchor ? this.content.querySelector(`#${CSS.escape(anchor)}`) : undefined;
    if (target) target.scrollIntoView({ block: 'start' });
    else this.content.scrollTop = 0;
  }

  private showResults(query: string): void {
    const words = searchForm(query).split(/\s+/).filter(Boolean);
    const results = this.index.filter((entry) => words.every((word) => entry.searchable.includes(word))).slice(0, 60);
    const items = results
      .map((entry) => `<li><a href="#" data-to="${entry.page}" data-anchor="${entry.anchor}"><strong>${escape(entry.title)}</strong><span>${escape(snippet(entry.text, words))}</span></a></li>`)
      .join('');
    this.content.innerHTML = `<h1>${escape(this.t('manual.results', { count: results.length }))}</h1>${
      results.length > 0 ? `<ul class="manual-results">${items}</ul>` : `<p>${escape(this.t('manual.noResults', { query }))}</p>`
    }`;
  }

  private blockHtml(block: Block, index: number): string {
    const id = `block-${index}`;
    switch (block.t) {
      case 'h2':
      case 'h3':
        return `<${block.t} id="${id}">${inlineHtml(block.v)}</${block.t}>`;
      case 'p':
        return `<p id="${id}" dir="auto">${inlineHtml(block.v)}</p>`;
      case 'ul':
      case 'ol':
        return `<${block.t} id="${id}">${block.items.map((item) => `<li dir="auto">${inlineHtml(item)}</li>`).join('')}</${block.t}>`;
      case 'code':
        return this.sampleHtml(block.v, id);
    }
  }

  private sampleHtml(code: string, id: string): string {
    return `<div class="manual-sample" id="${id}"><pre dir="auto">${escape(code)}</pre>
      <button class="button" type="button" data-try="${escape(code)}" title="${escape(this.t('manual.tryIt.tooltip'))}">${escape(this.t('manual.tryIt'))}</button></div>`;
  }

  private commandHtml(command: ManualCommand): string {
    const names = command.names.map((name) => `<code class="cmd">${escape(name)}</code>`).join(' ');
    const inputs = command.inputs ? `<span class="manual-inputs">${escape(this.t('manual.inputs'))} <code>${escape(command.inputs)}</code></span>` : '';
    const outputs = command.outputs ? `<span class="manual-outputs">${escape(this.t('manual.outputs'))}</span>` : '';
    const example = command.example ? this.sampleHtml(command.example, `example-${escape(command.key)}`) : '';
    return `<div class="manual-command" id="command-${escape(command.key)}"><p class="manual-names">${names} ${inputs} ${outputs}</p><p dir="auto">${inlineHtml(command.behaviour)}</p>${example}</div>`;
  }

  private wireTryIt(): void {
    for (const button of this.content.querySelectorAll<HTMLButtonElement>('[data-try]')) {
      button.addEventListener('click', () => {
        const code = button.dataset.try!;
        this.close();
        if (this.actions.isDefinition(code)) this.actions.tryInEditor(code);
        else this.actions.tryOnCommandLine(code);
      });
    }
  }
}

const escape = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function inlineHtml(runs: readonly Inline[]): string {
  return runs
    .map((run) => {
      switch (run.t) {
        case 'text':
          return escape(run.v);
        case 'code':
          return `<code dir="auto">${escape(run.v)}</code>`;
        case 'cmd':
          return `<code class="cmd">${escape(run.v)}</code>`;
        case 'strong':
          return `<strong>${inlineHtml(run.v)}</strong>`;
        case 'em':
          return `<em>${inlineHtml(run.v)}</em>`;
        case 'link':
          return `<a href="#" data-to="${run.to}">${inlineHtml(run.v)}</a>`;
      }
    })
    .join('');
}

function blockText(block: Block): string {
  if (block.t === 'code') return block.v;
  if ('items' in block) return block.items.map(inlineText).join(' ');
  return inlineText(block.v);
}

/** The search index: each paragraph of each page, and each command of the reference. */
export function buildIndex(manual: Manual, t: Translator): IndexEntry[] {
  const entries: IndexEntry[] = [];
  for (const page of manual.pages) {
    page.blocks.forEach((block, index) => {
      const text = blockText(block);
      entries.push({ page: page.id, anchor: `block-${index}`, title: page.title, text, searchable: searchForm(`${page.title} ${text}`) });
    });
  }
  for (const group of manual.reference) {
    for (const command of group.commands) {
      const text = `${command.names.join(', ')}: ${inlineText(command.behaviour)}`;
      entries.push({ page: REFERENCE, anchor: `command-${command.key}`, title: `${t('manual.reference')} · ${command.names[0]}`, text, searchable: searchForm(`${text} ${command.example ?? ''}`) });
    }
  }
  return entries;
}

/** The words around the first match, for a result line. */
function snippet(text: string, words: readonly string[]): string {
  const plain = text.replace(/\s+/g, ' ');
  const at = searchForm(plain).indexOf(words[0] ?? '');
  const start = Math.max(0, at - 40);
  return `${start > 0 ? '…' : ''}${plain.slice(start, start + 140)}${start + 140 < plain.length ? '…' : ''}`;
}
