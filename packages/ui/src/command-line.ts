// SPDX-License-Identifier: Apache-2.0
import { tokenize, wordBefore } from './logo-tokens';

/** Commands remembered for Up and Down. */
const RECALL_LIMIT = 200;
const MAX_SUGGESTIONS = 40;

/**
 * The command line (section 7.1): Up and Down recall earlier commands,
 * names are coloured as they are typed, and Tab completes command and
 * procedure names, listing them when several fit.
 *
 * The colours are drawn by a layer behind the input, whose own text is
 * transparent, so the field stays a plain input for typing, selection and
 * screen readers.
 */
export class CommandLine {
  private readonly colors: HTMLElement;
  private readonly list: HTMLElement;
  private readonly recalled: string[] = [];
  /** Position in `recalled` while going through it; equal to its length when not. */
  private recallIndex = 0;
  private draft = '';
  private suggestions: string[] = [];
  private selected = -1;
  private commands: ReadonlySet<string> = new Set();
  private procedures: ReadonlySet<string> = new Set();
  private names: string[] = [];
  /** Called with the text when Enter is pressed on a non-empty line. */
  onRun: (text: string) => void = () => {};

  constructor(
    readonly input: HTMLInputElement,
    container: HTMLElement,
  ) {
    this.colors = container.querySelector('.command-colors')!;
    this.list = container.querySelector('.completions')!;
    input.addEventListener('input', () => {
      this.paint();
      if (!this.list.hidden) this.suggest(false);
    });
    input.addEventListener('scroll', () => (this.colors.scrollLeft = input.scrollLeft));
    input.addEventListener('keydown', (event) => this.key(event));
    input.addEventListener('blur', () => this.closeList());
    this.list.addEventListener('mousedown', (event) => {
      const option = (event.target as HTMLElement).closest<HTMLElement>('[role="option"]');
      if (!option) return;
      event.preventDefault();
      this.accept(Number(option.dataset.index));
    });
  }

  /** The names to colour and complete: the language's commands, and the workspace's procedures. */
  setNames(commands: ReadonlySet<string>, procedures: readonly string[]): void {
    this.commands = commands;
    this.procedures = new Set(procedures.map((name) => name.toLowerCase()));
    this.names = [...new Set([...procedures, ...commands])].sort((a, b) => a.localeCompare(b));
    this.paint();
  }

  /** Puts text on the line, as when a history line is clicked. */
  set(text: string): void {
    this.input.value = text;
    this.recallIndex = this.recalled.length;
    this.paint();
    this.input.focus();
    this.input.setSelectionRange(text.length, text.length);
  }

  private key(event: KeyboardEvent): void {
    const listOpen = !this.list.hidden;
    if (listOpen && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault();
      this.select(this.selected + (event.key === 'ArrowDown' ? 1 : -1));
      return;
    }
    if (listOpen && (event.key === 'Enter' || event.key === 'Tab') && this.selected >= 0) {
      event.preventDefault();
      this.accept(this.selected);
      return;
    }
    if (event.key === 'Escape' && listOpen) {
      event.preventDefault();
      this.closeList();
      return;
    }
    if (event.key === 'Tab' && !event.shiftKey && !event.altKey && !event.ctrlKey) {
      if (this.suggest(true)) event.preventDefault();
      return;
    }
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      this.recall(event.key === 'ArrowUp' ? -1 : 1);
      return;
    }
    if (event.key === 'Enter') {
      const text = this.input.value;
      if (text.trim() === '') return;
      if (this.recalled[this.recalled.length - 1] !== text) this.recalled.push(text);
      if (this.recalled.length > RECALL_LIMIT) this.recalled.shift();
      this.recallIndex = this.recalled.length;
      this.closeList();
      this.onRun(text);
    }
  }

  private recall(step: number): void {
    if (this.recalled.length === 0) return;
    if (this.recallIndex === this.recalled.length) this.draft = this.input.value;
    this.recallIndex = Math.min(this.recalled.length, Math.max(0, this.recallIndex + step));
    const text = this.recallIndex === this.recalled.length ? this.draft : this.recalled[this.recallIndex]!;
    this.input.value = text;
    this.input.setSelectionRange(text.length, text.length);
    this.paint();
  }

  /** Completes the name before the caret. Returns whether there was anything to complete. */
  private suggest(complete: boolean): boolean {
    const caret = this.input.selectionStart ?? this.input.value.length;
    const { prefix } = wordBefore(this.input.value, caret);
    if (prefix === '') {
      this.closeList();
      return false;
    }
    const lower = prefix.toLowerCase();
    const matches = this.names.filter((name) => name.toLowerCase().startsWith(lower) && name.length > prefix.length).slice(0, MAX_SUGGESTIONS);
    if (matches.length === 0) {
      this.closeList();
      return false;
    }
    if (complete && matches.length === 1) {
      this.replaceWord(matches[0]!);
      this.closeList();
      return true;
    }
    if (complete) {
      const shared = commonPrefix(matches);
      if (shared.length > prefix.length) this.replaceWord(shared);
    }
    this.showList(matches);
    return true;
  }

  private showList(matches: string[]): void {
    this.suggestions = matches;
    this.list.replaceChildren(
      ...matches.map((name, index) => {
        const option = document.createElement('div');
        option.setAttribute('role', 'option');
        option.id = `completion-${index}`;
        option.dataset.index = String(index);
        option.textContent = name;
        option.className = this.procedures.has(name.toLowerCase()) ? 'procedure' : 'command';
        return option;
      }),
    );
    this.list.hidden = false;
    this.input.setAttribute('aria-expanded', 'true');
    this.select(0);
  }

  private select(index: number): void {
    if (this.suggestions.length === 0) return;
    this.selected = (index + this.suggestions.length) % this.suggestions.length;
    for (const option of this.list.children) option.setAttribute('aria-selected', String(option.id === `completion-${this.selected}`));
    this.input.setAttribute('aria-activedescendant', `completion-${this.selected}`);
    this.list.children[this.selected]?.scrollIntoView({ block: 'nearest' });
  }

  private accept(index: number): void {
    const name = this.suggestions[index];
    if (name) this.replaceWord(name);
    this.closeList();
  }

  private closeList(): void {
    this.list.hidden = true;
    this.suggestions = [];
    this.selected = -1;
    this.input.setAttribute('aria-expanded', 'false');
    this.input.removeAttribute('aria-activedescendant');
  }

  private replaceWord(name: string): void {
    const caret = this.input.selectionStart ?? this.input.value.length;
    const { start } = wordBefore(this.input.value, caret);
    this.input.setRangeText(name, start, caret, 'end');
    this.paint();
  }

  /** Redraws the coloured layer behind the input. */
  private paint(): void {
    const fragment = document.createDocumentFragment();
    for (const token of tokenize(this.input.value, this.commands, this.procedures)) {
      if (token.kind === 'space' || token.kind === 'text') {
        fragment.append(token.text);
        continue;
      }
      const span = document.createElement('span');
      span.className = `syntax-${token.kind}`;
      span.textContent = token.text;
      fragment.append(span);
    }
    this.colors.replaceChildren(fragment);
    this.colors.scrollLeft = this.input.scrollLeft;
  }
}

function commonPrefix(names: readonly string[]): string {
  let shared = names[0] ?? '';
  for (const name of names) {
    while (!name.toLowerCase().startsWith(shared.toLowerCase())) shared = shared.slice(0, -1);
  }
  return shared;
}
