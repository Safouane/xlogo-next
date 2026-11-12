// SPDX-License-Identifier: Apache-2.0
import type { Rgb } from '@xlogo-next/core';
import type { HostApi, Settings } from '@xlogo-next/host-api';
import { type LanguageCode, languageCodes, loadLanguage, nativeLanguageNames, translateProgram, type Translator } from '@xlogo-next/locales';
import { confirmDialog } from './dialogs';
import type { EngineClient } from './engine-client';

/**
 * The Tools menu (section 8.1): colour pickers, Startup files, the Procedure
 * Eraser and the Code Translator. This module loads on first use.
 */

const hex = (rgb: Rgb): string => `#${rgb.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;
const rgbOf = (value: string): Rgb => [1, 3, 5].map((start) => parseInt(value.slice(start, start + 2), 16)) as unknown as Rgb;

/** Tools, Pen colour and Screen colour: the system's colour picker, starting from the current colour. */
export async function pickColor(engine: EngineClient, which: 'pen' | 'screen'): Promise<void> {
  const reply = await engine.request({ op: 'colors' });
  const current = (reply.value as { pen: Rgb; screen: Rgb })[which];
  const input = document.createElement('input');
  input.type = 'color';
  input.value = hex(current);
  input.className = 'color-picker';
  document.body.append(input);
  input.addEventListener('change', () => void engine.request({ op: 'setColor', which, rgb: rgbOf(input.value) }));
  input.addEventListener('blur', () => input.remove());
  input.showPicker();
}

function sheet(title: string): { dialog: HTMLDialogElement; body: HTMLElement; actions: HTMLElement } {
  const dialog = document.createElement('dialog');
  dialog.className = 'sheet-dialog tool-dialog';
  const heading = document.createElement('header');
  heading.className = 'panel-header';
  const h2 = document.createElement('h2');
  h2.textContent = title;
  h2.id = `tool-${Date.now()}`;
  dialog.setAttribute('aria-labelledby', h2.id);
  heading.append(h2);
  const body = document.createElement('div');
  body.className = 'dialog-body';
  const actions = document.createElement('footer');
  actions.className = 'dialog-actions';
  dialog.append(heading, body, actions);
  document.body.append(dialog);
  dialog.addEventListener('close', () => dialog.remove());
  return { dialog, body, actions };
}

function button(label: string, onClick: () => void, primary = false): HTMLButtonElement {
  const element = document.createElement('button');
  element.type = 'button';
  element.className = primary ? 'button primary' : 'button';
  element.textContent = label;
  element.addEventListener('click', onClick);
  return element;
}

function paragraph(text: string, className = 'dialog-text'): HTMLParagraphElement {
  const element = document.createElement('p');
  element.className = className;
  element.textContent = text;
  return element;
}

/** Tools, Startup files: programs loaded at every start, whose procedures act as built-in commands. */
export function openStartupFiles(t: Translator, host: HostApi, engine: EngineClient, settings: () => Settings): void {
  const { dialog, body, actions } = sheet(t('menu.tools.startupFiles').replace(/…$/, ''));
  const list = document.createElement('ul');
  list.className = 'tool-list';
  list.setAttribute('role', 'listbox');
  let selected = -1;
  const render = (): void => {
    const files = settings().startupFiles;
    list.replaceChildren(
      ...files.map((file, index) => {
        const item = document.createElement('li');
        item.textContent = file;
        item.setAttribute('role', 'option');
        item.setAttribute('aria-selected', String(index === selected));
        item.tabIndex = 0;
        item.addEventListener('click', () => {
          selected = index;
          render();
        });
        return item;
      }),
    );
    if (files.length === 0) list.append(paragraph(t('startup.empty'), 'empty-note'));
  };
  body.append(paragraph(t('startup.intro')), list);
  actions.append(
    button(t('startup.add'), async () => {
      const chosen = await host.choosePrograms(t('startup.choose.title'), [{ name: t('file.filter.lgo'), extensions: ['lgo'] }]);
      if (chosen.length === 0) return;
      const files = [...new Set([...settings().startupFiles, ...chosen])];
      await host.updateSettings({ startupFiles: files });
      // The new files' procedures are available at once.
      const texts = (await Promise.all(chosen.map((file) => host.readProgram(file)))).flatMap((file) => (file.ok ? [file.text] : []));
      if (texts.length > 0) await engine.request({ op: 'loadLibrary', texts });
      render();
    }),
    button(t('startup.remove'), async () => {
      if (selected < 0) return;
      await host.updateSettings({ startupFiles: settings().startupFiles.filter((_file, index) => index !== selected) });
      selected = -1;
      render();
    }),
    button(t('dialog.close'), () => dialog.close(), true),
  );
  render();
  dialog.showModal();
}

/** Tools, Procedure Eraser: delete procedures, and change the order the editor shows them in. */
export async function openProcedureEraser(t: Translator, engine: EngineClient, changed: (procedures: readonly string[]) => void): Promise<void> {
  let names = (await engine.request({ op: 'procedureList' })).value as string[];
  const ticked = new Set<string>();
  let current = -1;
  const { dialog, body, actions } = sheet(t('menu.tools.procedureEraser').replace(/…$/, ''));
  const list = document.createElement('ul');
  list.className = 'tool-list';
  const render = (): void => {
    list.replaceChildren(
      ...names.map((name, index) => {
        const item = document.createElement('li');
        item.className = index === current ? 'current' : '';
        const label = document.createElement('label');
        const box = document.createElement('input');
        box.type = 'checkbox';
        box.checked = ticked.has(name);
        box.addEventListener('change', () => (box.checked ? ticked.add(name) : ticked.delete(name)));
        box.addEventListener('focus', () => {
          current = index;
          for (const [position, row] of [...list.children].entries()) row.classList.toggle('current', position === current);
        });
        label.append(box, ` ${name}`);
        item.append(label);
        return item;
      }),
    );
    if (names.length === 0) list.append(paragraph(t('eraser.empty'), 'empty-note'));
  };
  const move = async (step: number): Promise<void> => {
    const target = current + step;
    if (current < 0 || target < 0 || target >= names.length) return;
    [names[current], names[target]] = [names[target]!, names[current]!];
    current = target;
    await engine.request({ op: 'reorderProcedures', names });
    render();
    (list.children[current]?.querySelector('input') as HTMLInputElement | null)?.focus();
  };
  body.append(paragraph(t('eraser.intro')), list);
  actions.append(
    button(t('eraser.up'), () => void move(-1)),
    button(t('eraser.down'), () => void move(1)),
    button(t('eraser.delete'), async () => {
      if (ticked.size === 0) return;
      if (!(await confirmDialog(t, t('eraser.confirm', { count: ticked.size }), t('eraser.delete')))) return;
      const reply = await engine.request({ op: 'eraseProcedures', names: [...ticked] });
      names = reply.procedures as string[];
      ticked.clear();
      current = -1;
      changed(reply.procedures);
      render();
    }),
    button(t('dialog.close'), () => dialog.close(), true),
  );
  render();
  dialog.showModal();
}

/** Tools, Code Translator (10.3): converts a program between two of the ten languages. */
export function openCodeTranslator(t: Translator, current: LanguageCode, copy: () => void): void {
  const { dialog, body, actions } = sheet(t('menu.tools.codeTranslator').replace(/…$/, ''));
  const choice = (label: string, value: LanguageCode): { field: HTMLLabelElement; select: HTMLSelectElement } => {
    const field = document.createElement('label');
    field.className = 'field';
    const caption = document.createElement('span');
    caption.textContent = label;
    const select = document.createElement('select');
    for (const code of languageCodes) select.add(new Option(nativeLanguageNames[code], code, false, code === value));
    field.append(caption, select);
    return { field, select };
  };
  const from = choice(t('translator.from'), current);
  const to = choice(t('translator.to'), current === 'en' ? 'fr' : 'en');
  const area = (label: string, readOnly: boolean): { field: HTMLLabelElement; text: HTMLTextAreaElement } => {
    const field = document.createElement('label');
    field.className = 'field';
    const caption = document.createElement('span');
    caption.textContent = label;
    const text = document.createElement('textarea');
    text.className = 'code-area';
    text.rows = 8;
    text.spellcheck = false;
    text.readOnly = readOnly;
    text.dir = 'auto';
    field.append(caption, text);
    return { field, text };
  };
  const source = area(t('translator.source'), false);
  const result = area(t('translator.result'), true);
  const languages = document.createElement('div');
  languages.className = 'field-row';
  languages.append(from.field, to.field);
  body.append(languages, source.field, result.field, paragraph(t('translator.note'), 'empty-note'));
  actions.append(
    button(t('translator.translate'), async () => {
      const [fromLanguage, toLanguage] = await Promise.all([loadLanguage(from.select.value as LanguageCode), loadLanguage(to.select.value as LanguageCode)]);
      result.text.value = translateProgram(source.text.value, fromLanguage, toLanguage);
    }),
    button(t('translator.copy'), () => {
      result.text.focus();
      result.text.select();
      copy();
    }),
    button(t('dialog.close'), () => dialog.close(), true),
  );
  dialog.showModal();
  source.text.focus();
}
