// SPDX-License-Identifier: Apache-2.0
import {
  checkTranslation,
  englishStrings,
  keyContext,
  type LanguageCode,
  nativeLanguageNames,
  type TranslationNotes,
  type Translator,
  type UiKey,
} from '@xlogo-next/locales';
import { applyTexts } from './i18n';
import { placeIcons } from './icons';
import { searchForm } from './manual-panel';

/** What the editor needs from the rest of the interface. */
export interface TranslateHost {
  /** The user's corrections for the active language. */
  corrections(): Readonly<Record<string, string>>;
  /** Saves the whole set of corrections for the active language; the interface then shows them at once. */
  save(corrections: Readonly<Record<string, string>>): Promise<void>;
  /** Exports the corrections to a file the user chooses. Resolves with its name, undefined if cancelled, or false if it could not be written. */
  exportCorrections(): Promise<string | false | undefined>;
}

/** Why a string is worth a look: not translated, flagged by the back-translation, or neither. */
type Attention = 'missing' | 'flagged' | 'none';

interface Row {
  readonly key: UiKey;
  readonly attention: Attention;
  readonly element: HTMLElement;
  readonly searchable: string;
}

/**
 * Help > Translate (section 8.1, decisions M5 and M6): every interface string
 * of the active language beside its English and its note, strings that need
 * checking first. A correction must pass the same checks as the translation
 * pipeline; it is then saved for this user and changes the interface at once.
 * "Export corrections" writes them to a file for the project, which
 * `pnpm translate:import` merges into `ui/overrides`.
 */
export class TranslatePanel {
  private readonly cover: HTMLElement;
  private readonly list: HTMLElement;
  private readonly search: HTMLInputElement;
  private readonly onlyToCheck: HTMLInputElement;
  private readonly summary: HTMLElement;
  private readonly status: HTMLElement;
  private readonly exportButton: HTMLButtonElement;
  private rows: Row[] = [];
  private language: LanguageCode = 'en';
  /** The text the project ships, corrections not included. */
  private shipped: Readonly<Record<string, string>> = {};
  private returnFocus: HTMLElement | null = null;

  constructor(
    private t: Translator,
    private readonly host: TranslateHost,
  ) {
    this.cover = document.createElement('section');
    this.cover.className = 'panel-cover translate-panel';
    this.cover.hidden = true;
    this.cover.setAttribute('role', 'dialog');
    this.cover.setAttribute('aria-modal', 'true');
    this.cover.setAttribute('aria-labelledby', 'translate-title');
    this.cover.innerHTML = `
      <header class="panel-header">
        <h2 id="translate-title" data-text="translate.title"></h2>
        <span class="translate-language"></span>
        <input class="manual-search" type="search" data-placeholder="translate.search" data-label="translate.search" />
        <label class="translate-filter"><input type="checkbox" /> <span data-text="translate.onlyToCheck"></span></label>
        <span class="spacer"></span>
        <button class="button" type="button" data-action="export"><span data-text="translate.export"></span></button>
        <button class="tool" type="button" data-action="close" data-title="translate.close"><span data-icon="close"></span></button>
      </header>
      <div class="translate-body">
        <p class="translate-intro" data-text="translate.intro"></p>
        <p class="translate-summary"></p>
        <ul class="translate-list"></ul>
      </div>
      <footer class="translate-footer"><p class="translate-status" role="status"></p></footer>`;
    this.list = this.cover.querySelector('.translate-list')!;
    this.search = this.cover.querySelector('.manual-search')!;
    this.onlyToCheck = this.cover.querySelector('.translate-filter input')!;
    this.summary = this.cover.querySelector('.translate-summary')!;
    this.status = this.cover.querySelector('.translate-status')!;
    this.exportButton = this.cover.querySelector('[data-action="export"]')!;
    this.cover.querySelector('[data-action="close"]')!.addEventListener('click', () => this.close());
    this.exportButton.addEventListener('click', () => void this.exportCorrections());
    this.search.addEventListener('input', () => this.filter());
    this.onlyToCheck.addEventListener('change', () => this.filter());
    this.cover.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !(event.target instanceof HTMLTextAreaElement)) {
        event.preventDefault();
        this.close();
      }
    });
    document.body.append(this.cover);
    placeIcons(this.cover);
    applyTexts(this.cover, t);
  }

  get isOpen(): boolean {
    return !this.cover.hidden;
  }

  /** A language, with the text the project ships for it and what the pipeline flagged. */
  setLanguage(t: Translator, language: LanguageCode, shipped: Readonly<Record<string, string>>, notes: TranslationNotes): void {
    this.t = t;
    this.language = language;
    this.shipped = shipped;
    applyTexts(this.cover, t);
    this.cover.querySelector('.translate-language')!.textContent = nativeLanguageNames[language];
    this.renderRows(notes);
  }

  /** The interface text changed, as after a correction: only the panel's own words are shown again. */
  setTranslator(t: Translator): void {
    this.t = t;
    applyTexts(this.cover, t);
    this.showLimits();
    this.showSummary();
  }

  /** Each length limit, as a phrase: a bare "≤ 40" reads backwards in right-to-left text. */
  private showLimits(): void {
    for (const limit of this.list.querySelectorAll<HTMLElement>('.translate-max[data-max]')) limit.textContent = this.t('translate.limit', { max: Number(limit.dataset.max) });
  }

  open(): void {
    if (!this.isOpen) this.returnFocus = document.activeElement as HTMLElement | null;
    this.cover.hidden = false;
    this.status.textContent = '';
    this.search.focus();
  }

  close(): void {
    if (!this.isOpen) return;
    this.cover.hidden = true;
    this.returnFocus?.focus();
  }

  private renderRows(notes: TranslationNotes): void {
    this.list.replaceChildren();
    this.rows = [];
    const english = this.language === 'en';
    this.cover.querySelector<HTMLElement>('.translate-intro')!.dataset.text = english ? 'translate.englishOnly' : 'translate.intro';
    applyTexts(this.cover, this.t);
    this.onlyToCheck.disabled = english;
    this.search.disabled = english;
    if (english) {
      this.showSummary();
      return;
    }
    const attention = (key: UiKey): Attention => {
      const shipped = this.shipped[key];
      if (shipped === undefined) return 'missing';
      // A review note on the initial text no longer applies once the project has corrected it.
      return notes.flagged[key] && shipped === notes.baseline[key] ? 'flagged' : 'none';
    };
    const order: Record<Attention, number> = { missing: 0, flagged: 1, none: 2 };
    const keys = (Object.keys(englishStrings) as UiKey[]).map((key, index) => ({ key, index, attention: attention(key) }));
    keys.sort((a, b) => order[a.attention] - order[b.attention] || a.index - b.index);
    for (const { key, attention: kind } of keys) {
      const element = this.rowElement(key, kind, notes.flagged[key]);
      this.list.append(element);
      const searchable = searchForm(`${key} ${englishStrings[key]} ${this.shipped[key] ?? ''} ${this.host.corrections()[key] ?? ''}`);
      this.rows.push({ key, attention: kind, element, searchable });
    }
    applyTexts(this.list, this.t);
    this.showLimits();
    this.filter();
  }

  private rowElement(key: UiKey, attention: Attention, flag: string | undefined): HTMLElement {
    const row = document.createElement('li');
    row.className = 'translate-row';
    row.dataset.key = key;
    const note = keyContext(key).note;
    const max = keyContext(key).max;
    row.innerHTML = `
      <div class="translate-meta">
        <code></code>
        ${attention === 'missing' ? '<span class="badge warn" data-text="translate.missing"></span>' : ''}
        ${attention === 'flagged' ? '<span class="badge warn" data-text="translate.flagged"></span>' : ''}
        <span class="badge corrected" data-text="translate.corrected" hidden></span>
      </div>
      <p class="translate-english" lang="en" dir="ltr"></p>
      ${note ? '<p class="translate-note" lang="en" dir="ltr"></p>' : ''}
      ${attention === 'flagged' && flag ? '<p class="translate-flag" lang="en" dir="ltr"></p>' : ''}
      <textarea rows="2" spellcheck="true" dir="auto"></textarea>
      <div class="translate-actions">
        <button class="button primary" type="button" data-action="save"><span data-text="translate.save"></span></button>
        <button class="button" type="button" data-action="undo"><span data-text="translate.undo"></span></button>
        <span class="translate-max"></span>
      </div>
      <p class="translate-problem" role="alert" hidden></p>`;
    row.querySelector('code')!.textContent = key;
    row.querySelector('.translate-english')!.textContent = englishStrings[key];
    if (note) row.querySelector('.translate-note')!.textContent = note;
    if (attention === 'flagged' && flag) row.querySelector('.translate-flag')!.textContent = flag;
    if (max !== undefined) row.querySelector<HTMLElement>('.translate-max')!.dataset.max = String(max);
    const field = row.querySelector('textarea')!;
    field.lang = this.language;
    field.value = this.current(key);
    field.setAttribute('aria-label', englishStrings[key]);
    const save = row.querySelector<HTMLButtonElement>('[data-action="save"]')!;
    const undo = row.querySelector<HTMLButtonElement>('[data-action="undo"]')!;
    const refresh = (): void => {
      const corrected = key in this.host.corrections();
      row.querySelector<HTMLElement>('.badge.corrected')!.hidden = !corrected;
      undo.hidden = !corrected;
      save.disabled = field.value === this.current(key);
    };
    field.addEventListener('input', refresh);
    field.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        void this.saveRow(key, row);
      }
    });
    save.addEventListener('click', () => void this.saveRow(key, row));
    undo.addEventListener('click', () => void this.undoRow(key, row));
    refresh();
    return row;
  }

  /** The text in use: the user's correction, or the shipped translation, or the English it falls back to. */
  private current(key: UiKey): string {
    return this.host.corrections()[key] ?? this.shipped[key] ?? englishStrings[key];
  }

  private showProblem(row: HTMLElement, problem: string | undefined): void {
    const line = row.querySelector<HTMLElement>('.translate-problem')!;
    line.hidden = problem === undefined;
    line.textContent = problem === undefined ? '' : this.t('translate.problem', { problem });
  }

  private async saveRow(key: UiKey, row: HTMLElement): Promise<void> {
    const field = row.querySelector('textarea')!;
    const text = field.value;
    if (text === this.current(key)) return;
    const problems = checkTranslation(this.language, { [key]: text });
    if (problems.length > 0) {
      this.showProblem(row, problems.map((entry) => entry.problem).join('; '));
      field.focus();
      return;
    }
    this.showProblem(row, undefined);
    const corrections = { ...this.host.corrections() };
    // Back to exactly the shipped text: no correction is needed.
    if (text === this.shipped[key]) delete corrections[key];
    else corrections[key] = text;
    await this.host.save(corrections);
    this.afterChange(row);
  }

  private async undoRow(key: UiKey, row: HTMLElement): Promise<void> {
    const corrections = { ...this.host.corrections() };
    delete corrections[key];
    await this.host.save(corrections);
    row.querySelector('textarea')!.value = this.current(key);
    this.showProblem(row, undefined);
    this.afterChange(row);
  }

  private afterChange(row: HTMLElement): void {
    row.querySelector('textarea')!.dispatchEvent(new Event('input'));
    this.showSummary();
  }

  private filter(): void {
    const words = searchForm(this.search.value).split(/\s+/).filter(Boolean);
    const only = this.onlyToCheck.checked;
    for (const row of this.rows) {
      const shown = (!only || row.attention !== 'none') && words.every((word) => row.searchable.includes(word));
      row.element.hidden = !shown;
    }
    this.showSummary();
  }

  private showSummary(): void {
    const toCheck = this.rows.filter((row) => row.attention !== 'none').length;
    const corrected = Object.keys(this.host.corrections()).length;
    this.summary.textContent = this.language === 'en' ? '' : this.t('translate.summary', { toCheck, corrected });
    this.exportButton.disabled = corrected === 0;
  }

  private async exportCorrections(): Promise<void> {
    const result = await this.host.exportCorrections();
    if (result === undefined) return;
    this.status.textContent = result === false ? this.t('translate.export.failed') : this.t('translate.export.done', { name: result });
  }
}
