// SPDX-License-Identifier: Apache-2.0
import type { Translator } from '@xlogo-next/locales';
import type { DialogRequest } from './engine-client';

/**
 * The dialogs a running program opens: `message` shows text and waits for
 * OK; `read` asks for a line of text (sections 6.6 and 6.16). If the program
 * is stopped while one is open, `closeAll` dismisses it.
 */
export class ProgramDialogs {
  private readonly open = new Set<HTMLDialogElement>();

  constructor(private t: () => Translator) {}

  get isOpen(): boolean {
    return this.open.size > 0;
  }

  show(request: DialogRequest): Promise<string | undefined> {
    const t = this.t();
    const dialog = document.createElement('dialog');
    dialog.className = 'sheet-dialog program-dialog';
    const body = document.createElement('form');
    body.method = 'dialog';
    const text = document.createElement('p');
    text.className = 'dialog-text';
    text.textContent = request.op === 'showMessage' ? request.text : request.title;
    text.id = `program-dialog-${Date.now()}`;
    dialog.setAttribute('aria-labelledby', text.id);
    const content = document.createElement('div');
    content.className = 'dialog-body';
    content.append(text);
    let field: HTMLInputElement | undefined;
    if (request.op === 'askText') {
      field = document.createElement('input');
      field.type = 'text';
      field.className = 'text-field';
      field.spellcheck = false;
      field.setAttribute('aria-labelledby', text.id);
      content.append(field);
    }
    const actions = document.createElement('div');
    actions.className = 'dialog-actions';
    const ok = document.createElement('button');
    ok.className = 'button primary';
    ok.value = 'ok';
    ok.textContent = t('dialog.ok');
    actions.append(ok);
    body.append(content, actions);
    dialog.append(body);
    document.body.append(dialog);
    this.open.add(dialog);
    dialog.showModal();
    (field ?? ok).focus();
    return new Promise((resolve) => {
      dialog.addEventListener('close', () => {
        this.open.delete(dialog);
        dialog.remove();
        resolve(field ? field.value : undefined);
      });
    });
  }

  closeAll(): void {
    for (const dialog of [...this.open]) dialog.close();
  }

  setTranslator(t: () => Translator): void {
    this.t = t;
  }
}
