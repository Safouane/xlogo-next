// SPDX-License-Identifier: Apache-2.0
import type { EditorView } from '@codemirror/view';
import type { Translator } from '@xlogo-next/locales';
import { createEditor } from './editor';
import { applyTexts } from './i18n';
import { placeIcons } from './icons';

/**
 * The procedure editor, as a panel over the whole window (decision I1). This
 * module and CodeMirror load only when the editor first opens, which keeps
 * them out of startup time and memory.
 *
 * Provisional until step 3 of the interface phase: it keeps its own text, and
 * Save and close runs that text, which defines its procedures.
 */
export class EditorPanel {
  private readonly cover: HTMLElement;
  private readonly body: HTMLElement;
  private view: EditorView | undefined;
  private savedText = '';
  private returnFocus: HTMLElement | null = null;

  constructor(
    private t: Translator,
    private commandNames: ReadonlySet<string>,
    private readonly onSave: (source: string) => void,
  ) {
    this.cover = document.createElement('section');
    this.cover.className = 'panel-cover';
    this.cover.hidden = true;
    this.cover.setAttribute('role', 'dialog');
    this.cover.setAttribute('aria-modal', 'true');
    this.cover.innerHTML = `
      <header class="panel-header">
        <h2 data-text="editor.title"></h2>
        <button class="tool labelled" type="button" data-action="save"><span data-icon="editor"></span><span data-text="editor.save"></span></button>
        <button class="tool labelled" type="button" data-action="discard"><span data-icon="close"></span><span data-text="editor.discard"></span></button>
      </header>
      <div class="panel-body"></div>`;
    this.body = this.cover.querySelector('.panel-body')!;
    this.cover.setAttribute('aria-labelledby', 'editor-title');
    this.cover.querySelector('h2')!.id = 'editor-title';
    this.cover.querySelector('[data-action="save"]')!.addEventListener('click', () => this.close(true));
    this.cover.querySelector('[data-action="discard"]')!.addEventListener('click', () => this.close(false));
    this.cover.addEventListener('keydown', (event) => {
      if (!event.altKey || event.ctrlKey || event.metaKey) return;
      const key = event.key.toLowerCase();
      if (key === 'q' || key === 'c') {
        event.preventDefault();
        this.close(key === 'q');
      }
    });
    document.body.append(this.cover);
    placeIcons(this.cover);
    this.applyTexts();
  }

  get isOpen(): boolean {
    return !this.cover.hidden;
  }

  /** After a language change: new labels, and the new command names for highlighting. */
  setLanguage(t: Translator, commandNames: ReadonlySet<string>): void {
    this.t = t;
    this.commandNames = commandNames;
    this.applyTexts();
    if (this.view) this.rebuild(this.view.state.doc.toString());
  }

  open(): void {
    if (this.isOpen) return;
    this.returnFocus = document.activeElement as HTMLElement | null;
    this.rebuild(this.savedText);
    this.cover.hidden = false;
    this.view!.focus();
  }

  close(save: boolean): void {
    if (!this.isOpen || !this.view) return;
    const text = this.view.state.doc.toString();
    this.cover.hidden = true;
    this.view.destroy();
    this.view = undefined;
    if (save) {
      this.savedText = text;
      if (text.trim() !== '') this.onSave(text);
    }
    this.returnFocus?.focus();
  }

  private rebuild(text: string): void {
    this.view?.destroy();
    this.view = createEditor(this.body, text, this.commandNames);
  }

  private applyTexts(): void {
    applyTexts(this.cover, this.t);
    for (const button of this.cover.querySelectorAll<HTMLButtonElement>('[data-action]')) {
      button.title = `${button.textContent?.trim() ?? ''} (Alt+${button.dataset.action === 'save' ? 'Q' : 'C'})`;
    }
  }
}
