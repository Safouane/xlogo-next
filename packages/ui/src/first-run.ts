// SPDX-License-Identifier: Apache-2.0
import type { HostApi } from '@xlogo-next/host-api';
import { type LanguageCode, languageCodes, nativeLanguageNames, type Translator } from '@xlogo-next/locales';
import { confirmDialog, dialogAnswer } from './dialogs';
import { flagSvg } from './flags';

/**
 * The first run's language dialog: each language's own name and its flag,
 * the current language chosen, so that Enter keeps it. Shown, not yet
 * answered; the layout check also measures it.
 */
export function languageDialog(t: Translator, current: LanguageCode): HTMLDialogElement {
  const dialog = document.createElement('dialog');
  dialog.className = 'sheet-dialog first-run';
  dialog.setAttribute('aria-labelledby', 'first-run-title');
  const options = languageCodes
    .map(
      (code) => `<label class="language-choice" lang="${code}" dir="${code === 'ar' ? 'rtl' : 'ltr'}">
        <input type="radio" name="language" value="${code}" ${code === current ? 'checked' : ''} />
        <span class="flag-box">${flagSvg(code, 36)}</span><span class="language-name">${nativeLanguageNames[code]}</span></label>`,
    )
    .join('');
  dialog.innerHTML = `<form method="dialog">
      <header class="panel-header"><h2 id="first-run-title"></h2></header>
      <div class="dialog-body"><p class="dialog-text"></p><fieldset class="language-grid">${options}</fieldset></div>
      <div class="dialog-actions"><button class="button primary" value="ok"></button></div></form>`;
  dialog.querySelector('h2')!.textContent = t('firstRun.title');
  dialog.querySelector('.dialog-text')!.textContent = t('firstRun.chooseLanguage');
  dialog.querySelector('fieldset')!.setAttribute('aria-label', t('preferences.language'));
  dialog.querySelector('button')!.textContent = t('firstRun.continue');
  document.body.append(dialog);
  dialog.showModal();
  dialog.querySelector<HTMLInputElement>('input:checked')?.focus();
  return dialog;
}

/**
 * The first run (section 7.1, decision I4): the language dialog, French
 * chosen; then, if old XLogo's settings file exists, an offer to import it
 * (8.2, 9.4). This module loads only on the first run.
 */
export async function firstRun(
  t: Translator,
  host: HostApi,
  current: LanguageCode,
  oldSettings: boolean,
  translatorFor: (language: LanguageCode) => Promise<Translator>,
): Promise<void> {
  const dialog = languageDialog(t, current);
  const chosenInput = (): HTMLInputElement | null => dialog.querySelector<HTMLInputElement>('input:checked');
  let chosen = current;
  dialog.addEventListener('change', () => (chosen = (chosenInput()?.value ?? current) as LanguageCode));
  await dialogAnswer(dialog);
  // Saving the choice also records that the first run is done.
  await host.updateSettings({ language: chosen });
  // The import question comes in the language just chosen.
  const next = chosen === current ? t : await translatorFor(chosen);
  if (oldSettings && (await confirmDialog(next, next('firstRun.importQuestion'), next('firstRun.import'), next('firstRun.notNow')))) {
    await host.importOldSettings();
  }
}
