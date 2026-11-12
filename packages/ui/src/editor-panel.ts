// SPDX-License-Identifier: Apache-2.0
import { redo, undo } from '@codemirror/commands';
import { openSearchPanel } from '@codemirror/search';
import type { Translator, UiKey } from '@xlogo-next/locales';
import { LogoEditor } from './editor';
import { applyTexts } from './i18n';
import { placeIcons } from './icons';

/** What the editor needs from the rest of the interface. */
export interface EditorHost {
  /** The editor's text: these procedures, or all of them, and the main command. */
  load(names: readonly string[] | undefined): Promise<{ text: string; mainCommand: string }>;
  /** Defines the text's procedures, all or none. Resolves with an error message, or undefined when saved. */
  save(text: string, mainCommand: string): Promise<string | undefined>;
  /** The editor has closed, saved or not. */
  closed(): void;
  editCommand(command: 'cut' | 'copy' | 'paste'): void;
}

export interface EditorState {
  readonly t: Translator;
  readonly commands: ReadonlySet<string>;
  readonly procedures: ReadonlySet<string>;
  readonly highlighting: boolean;
}

/** CodeMirror's search words, in the active language. */
function searchPhrases(t: Translator): Record<string, string> {
  const pairs: [string, UiKey][] = [
    ['Find', 'search.find'],
    ['Replace', 'search.replace'],
    ['next', 'search.next'],
    ['previous', 'search.previous'],
    ['all', 'search.all'],
    ['match case', 'search.matchCase'],
    ['regexp', 'search.regexp'],
    ['by word', 'search.byWord'],
    ['replace', 'search.replaceOne'],
    ['replace all', 'search.replaceAll'],
    ['close', 'dialog.close'],
  ];
  return Object.fromEntries(pairs.map(([phrase, key]) => [phrase, t(key)]));
}

/**
 * The procedure editor (section 7.2), as a panel over the whole window
 * (decision I1). It loads, with CodeMirror, only when first opened.
 *
 * - Save and close (Alt+Q) defines every procedure in the text, all or none,
 *   and keeps the panel open with the message if the text has an error.
 * - Discard and close (Alt+C) drops the changes; the close button asks first
 *   when there are changes.
 * - Removing text does not delete a procedure, and the panel says so.
 */
export class EditorPanel {
  private readonly cover: HTMLElement;
  private readonly body: HTMLElement;
  private readonly mainField: HTMLInputElement;
  private readonly problem: HTMLElement;
  private editor: LogoEditor | undefined;
  private loaded = { text: '', mainCommand: '' };
  private returnFocus: HTMLElement | null = null;
  private busy = false;

  constructor(
    private state: EditorState,
    private readonly host: EditorHost,
  ) {
    this.cover = document.createElement('section');
    this.cover.className = 'panel-cover editor-panel';
    this.cover.hidden = true;
    this.cover.setAttribute('role', 'dialog');
    this.cover.setAttribute('aria-modal', 'true');
    this.cover.setAttribute('aria-labelledby', 'editor-title');
    const tool = (action: string, icon: string, title: UiKey): string =>
      `<button class="tool" type="button" data-action="${action}" data-title="${title}"><span data-icon="${icon}"></span></button>`;
    this.cover.innerHTML = `
      <header class="panel-header">
        <h2 id="editor-title" data-text="editor.title"></h2>
        <div class="panel-tools" role="toolbar">
          ${tool('undo', 'undo', 'editor.undo')}${tool('redo', 'redo', 'editor.redo')}
          <span class="separator" role="separator"></span>
          ${tool('cut', 'cut', 'menu.edit.cut')}${tool('copy', 'copy', 'menu.edit.copy')}${tool('paste', 'paste', 'menu.edit.paste')}
          <span class="separator" role="separator"></span>
          ${tool('find', 'find', 'editor.find')}${tool('print', 'print', 'editor.print')}
        </div>
        <button class="button primary" type="button" data-action="save"><span data-text="editor.save"></span></button>
        <button class="button" type="button" data-action="discard"><span data-text="editor.discard"></span></button>
        <button class="tool" type="button" data-action="close" data-title="editor.close"><span data-icon="close"></span></button>
      </header>
      <div class="panel-body"></div>
      <footer class="editor-footer">
        <label class="main-command"><span data-text="editor.mainCommand"></span>
          <input type="text" spellcheck="false" autocomplete="off" data-placeholder="editor.mainCommand.hint" />
        </label>
        <p class="editor-problem" role="alert" hidden></p>
        <p class="editor-note" data-text="editor.deletionNote"></p>
      </footer>`;
    this.body = this.cover.querySelector('.panel-body')!;
    this.mainField = this.cover.querySelector('.main-command input')!;
    this.problem = this.cover.querySelector('.editor-problem')!;
    const actions: Record<string, () => void> = {
      undo: () => this.editor && undo(this.editor.view),
      redo: () => this.editor && redo(this.editor.view),
      cut: () => this.host.editCommand('cut'),
      copy: () => this.host.editCommand('copy'),
      paste: () => this.host.editCommand('paste'),
      find: () => this.editor && openSearchPanel(this.editor.view),
      print: () => this.print(),
      save: () => void this.save(),
      discard: () => this.close(),
      close: () => void this.closeAsking(),
    };
    for (const button of this.cover.querySelectorAll<HTMLButtonElement>('[data-action]')) {
      if (['cut', 'copy', 'paste', 'undo', 'redo'].includes(button.dataset.action!)) button.addEventListener('mousedown', (event) => event.preventDefault());
      button.addEventListener('click', () => actions[button.dataset.action!]?.());
    }
    this.cover.addEventListener('keydown', (event) => {
      if (!event.altKey || event.ctrlKey || event.metaKey) return;
      const key = event.key.toLowerCase();
      if (key === 'q' || key === 'c') {
        event.preventDefault();
        if (key === 'q') void this.save();
        else this.close();
      }
    });
    document.body.append(this.cover);
    placeIcons(this.cover);
    this.applyTexts();
  }

  get isOpen(): boolean {
    return !this.cover.hidden;
  }

  /** After a language or settings change. */
  update(state: EditorState): void {
    this.state = state;
    this.applyTexts();
    this.editor?.reconfigure(this.options());
  }

  /** Opens on these procedures, or on all of them (`edit`, `editall`, EDITOR, Alt+E). */
  async open(names?: readonly string[]): Promise<void> {
    if (this.isOpen) return;
    this.returnFocus = document.activeElement as HTMLElement | null;
    this.loaded = await this.host.load(names);
    this.editor?.destroy();
    this.editor = new LogoEditor(this.body, this.loaded.text, this.options());
    this.mainField.value = this.loaded.mainCommand;
    this.showProblem(undefined);
    this.cover.hidden = false;
    this.editor.view.focus();
  }

  private get changed(): boolean {
    return !!this.editor && (this.editor.text !== this.loaded.text || this.mainField.value !== this.loaded.mainCommand);
  }

  private async save(): Promise<void> {
    if (!this.editor || this.busy) return;
    this.busy = true;
    const problem = await this.host.save(this.editor.text, this.mainField.value);
    this.busy = false;
    if (problem) {
      this.showProblem(problem);
      return;
    }
    this.close();
  }

  /** The close button: asks before dropping changes (deliberate change 1 of section 2). */
  private async closeAsking(): Promise<void> {
    if (this.changed && !(await this.confirmDiscard())) return;
    this.close();
  }

  close(): void {
    if (!this.isOpen) return;
    this.cover.hidden = true;
    this.editor?.destroy();
    this.editor = undefined;
    this.host.closed();
    this.returnFocus?.focus();
  }

  private confirmDiscard(): Promise<boolean> {
    const t = this.state.t;
    const dialog = document.createElement('dialog');
    dialog.className = 'sheet-dialog';
    dialog.innerHTML = `<form method="dialog"><div class="dialog-body"><p class="dialog-text"></p></div>
      <div class="dialog-actions"><button class="button" value="keep"></button><button class="button primary" value="discard"></button></div></form>`;
    dialog.querySelector('.dialog-text')!.textContent = t('editor.confirmDiscard');
    const [keep, discard] = dialog.querySelectorAll('button');
    keep!.textContent = t('editor.keepEditing');
    discard!.textContent = t('editor.discardChanges');
    document.body.append(dialog);
    dialog.showModal();
    keep!.focus();
    return new Promise((resolve) => {
      dialog.addEventListener('close', () => {
        dialog.remove();
        resolve(dialog.returnValue === 'discard');
      });
    });
  }

  /** Prints the procedures and the main command through the system's print dialog. */
  private print(): void {
    if (!this.editor) return;
    const sheet = document.createElement('pre');
    sheet.className = 'print-sheet';
    const main = this.mainField.value.trim();
    sheet.textContent = main ? `# ${this.state.t('editor.mainCommand')}: ${main}\n\n${this.editor.text}` : this.editor.text;
    document.body.append(sheet);
    document.body.classList.add('printing');
    window.print();
    document.body.classList.remove('printing');
    sheet.remove();
  }

  private showProblem(message: string | undefined): void {
    this.problem.hidden = message === undefined;
    this.problem.textContent = message ?? '';
  }

  private options() {
    return { ...this.state, phrases: searchPhrases(this.state.t) };
  }

  private applyTexts(): void {
    applyTexts(this.cover, this.state.t);
    const save = this.cover.querySelector<HTMLElement>('[data-action="save"]')!;
    const discard = this.cover.querySelector<HTMLElement>('[data-action="discard"]')!;
    save.title = `${save.textContent?.trim() ?? ''} (Alt+Q)`;
    discard.title = `${discard.textContent?.trim() ?? ''} (Alt+C)`;
  }
}
