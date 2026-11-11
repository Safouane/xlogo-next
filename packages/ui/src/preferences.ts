// SPDX-License-Identifier: Apache-2.0
import { type Settings, SETTINGS_LANGUAGES, type Theme, THEMES } from '@xlogo-next/host-api';
import { nativeLanguageNames, type Translator, type UiKey } from '@xlogo-next/locales';
import { applyTexts } from './i18n';

const THEME_TEXT: Readonly<Record<Theme, UiKey>> = {
  light: 'theme.light',
  dark: 'theme.dark',
  highContrast: 'theme.highContrast',
  system: 'theme.system',
};

/**
 * Preferences (section 8.2), loaded on first use. Step 1 of the interface
 * phase has the General tab's language and theme; the other tabs follow in
 * step 5. Every change applies at once.
 */
export class PreferencesDialog {
  private readonly dialog: HTMLDialogElement;

  constructor(
    private t: Translator,
    private readonly update: (change: Partial<Settings>) => void,
  ) {
    this.dialog = document.createElement('dialog');
    this.dialog.className = 'sheet-dialog';
    this.dialog.setAttribute('aria-labelledby', 'preferences-title');
    const languages = SETTINGS_LANGUAGES.map((code) => `<option value="${code}" lang="${code}">${nativeLanguageNames[code]}</option>`).join('');
    const themes = THEMES.map(
      (theme) => `<label><input type="radio" name="theme" value="${theme}" /> <span data-text="${THEME_TEXT[theme]}"></span></label>`,
    ).join('');
    this.dialog.innerHTML = `
      <header class="panel-header"><h2 id="preferences-title" data-text="preferences.title"></h2></header>
      <div class="tabs" role="tablist"><button type="button" role="tab" aria-selected="true" data-text="preferences.general"></button></div>
      <div class="dialog-body" role="tabpanel">
        <label class="field"><span data-text="preferences.language"></span><select name="language">${languages}</select></label>
        <fieldset><legend data-text="preferences.theme"></legend>${themes}</fieldset>
      </div>
      <footer class="dialog-actions"><button class="button primary" type="button" data-text="dialog.close"></button></footer>`;
    this.dialog.querySelector('select')!.addEventListener('change', (event) => {
      this.update({ language: (event.target as HTMLSelectElement).value as Settings['language'] });
    });
    for (const radio of this.dialog.querySelectorAll<HTMLInputElement>('input[name="theme"]')) {
      radio.addEventListener('change', () => this.update({ theme: radio.value as Theme }));
    }
    this.dialog.querySelector('footer button')!.addEventListener('click', () => this.dialog.close());
    document.body.append(this.dialog);
    applyTexts(this.dialog, t);
  }

  setLanguage(t: Translator): void {
    this.t = t;
    applyTexts(this.dialog, t);
  }

  show(settings: Settings): void {
    this.dialog.querySelector('select')!.value = settings.language;
    for (const radio of this.dialog.querySelectorAll<HTMLInputElement>('input[name="theme"]')) radio.checked = radio.value === settings.theme;
    if (!this.dialog.open) this.dialog.showModal();
  }

  /** Keeps the controls in step when settings change elsewhere. */
  refresh(settings: Settings): void {
    if (this.dialog.open) this.show(settings);
  }
}
