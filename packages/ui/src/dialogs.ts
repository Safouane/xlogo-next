// SPDX-License-Identifier: Apache-2.0
import type { Translator } from '@xlogo-next/locales';
import type { DialogRequest } from './engine-client';

/**
 * Resolves with the value of the button that closed a `<form method="dialog">`
 * dialog, or with its return value when it closed another way (Escape gives
 * an empty one), then removes it. The answer comes from the form's submit
 * event as well as the close event, because Chromium holds back the close
 * event while a window is hidden.
 */
export function dialogAnswer(dialog: HTMLDialogElement, closed: () => void = () => {}): Promise<string> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (value: string): void => {
      if (done) return;
      done = true;
      closed();
      if (dialog.open) dialog.close(value);
      dialog.remove();
      resolve(value);
    };
    dialog.querySelector('form')?.addEventListener('submit', (event) => {
      event.preventDefault();
      finish((event.submitter as HTMLButtonElement | null)?.value ?? '');
    });
    dialog.addEventListener('close', () => finish(dialog.returnValue));
  });
}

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

  async show(request: DialogRequest): Promise<string | undefined> {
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
    await dialogAnswer(dialog, () => this.open.delete(dialog));
    return field ? field.value : undefined;
  }

  closeAll(): void {
    for (const dialog of [...this.open]) dialog.close();
  }

  setTranslator(t: () => Translator): void {
    this.t = t;
  }
}

/** Asks a yes-or-no question; resolves true when the user chooses `ok`. Cancel has the focus. */
export async function confirmDialog(t: Translator, message: string, ok: string, cancel = t('dialog.cancel')): Promise<boolean> {
  const dialog = document.createElement('dialog');
  dialog.className = 'sheet-dialog';
  dialog.innerHTML = `<form method="dialog"><div class="dialog-body"><p class="dialog-text"></p></div>
    <div class="dialog-actions"><button class="button" value="cancel"></button><button class="button primary" value="ok"></button></div></form>`;
  dialog.querySelector('.dialog-text')!.textContent = message;
  const [cancelButton, accept] = dialog.querySelectorAll('button');
  cancelButton!.textContent = cancel;
  accept!.textContent = ok;
  document.body.append(dialog);
  dialog.showModal();
  cancelButton!.focus();
  return (await dialogAnswer(dialog)) === 'ok';
}
