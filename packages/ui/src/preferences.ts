// SPDX-License-Identifier: Apache-2.0
import {
  BORDER_PATTERNS,
  DEFAULT_SETTINGS,
  HIGHLIGHT_KINDS,
  type HighlightKind,
  type HostApi,
  type Settings,
  SETTINGS_LANGUAGES,
  type Theme,
  THEMES,
} from '@xlogo-next/host-api';
import { nativeLanguageNames, type Translator, type UiKey } from '@xlogo-next/locales';
import { borderTileUrl } from './appearance';
import { applyTexts } from './i18n';
import { createTurtleElement } from './turtle-shapes';

const THEME_TEXT: Readonly<Record<Theme, UiKey>> = {
  light: 'theme.light',
  dark: 'theme.dark',
  highContrast: 'theme.highContrast',
  system: 'theme.system',
};

const HIGHLIGHT_TEXT: Readonly<Record<HighlightKind, UiKey>> = {
  command: 'highlight.command',
  comment: 'highlight.comment',
  bracket: 'highlight.bracket',
  operand: 'highlight.operand',
};

const TABS: readonly { id: string; text: UiKey }[] = [
  { id: 'general', text: 'preferences.general' },
  { id: 'turtle', text: 'preferences.turtle' },
  { id: 'options', text: 'preferences.options' },
  { id: 'sound', text: 'preferences.sound' },
  { id: 'font', text: 'preferences.font' },
  { id: 'highlighter', text: 'preferences.highlighter' },
];

const SVG = 'http://www.w3.org/2000/svg';

/** What the Sound tab needs from the main window. */
export interface SoundPreferences {
  /** The names of the connected MIDI output devices. */
  midiOutputs(): Promise<readonly string[]>;
  /** Plays a few notes with this instrument. */
  tryInstrument(instrument: number): void;
}

/**
 * Preferences (section 8.2): General, Turtle, Options, Sound, Font and
 * Highlighter. Every change applies at once and is saved; the drawing
 * defaults apply at the next start or `resetall`. Loaded on first use.
 *
 * Controls name their setting in `data-key`; `data-key="highlight.comment.bold"`
 * reaches inside the highlight settings.
 */
export class PreferencesDialog {
  private readonly dialog: HTMLDialogElement;
  private settings: Settings = DEFAULT_SETTINGS;
  private fontsLoaded = false;

  constructor(
    private t: Translator,
    private readonly host: HostApi,
    private readonly fonts: () => Promise<readonly string[]>,
    private readonly sound: SoundPreferences,
  ) {
    this.dialog = document.createElement('dialog');
    this.dialog.className = 'sheet-dialog preferences';
    this.dialog.setAttribute('aria-labelledby', 'preferences-title');
    this.dialog.innerHTML = this.markup();
    this.wire();
    document.body.append(this.dialog);
    this.drawTurtles();
    applyTexts(this.dialog, t);
    this.showInstruments();
  }

  private markup(): string {
    const option = (value: string | number, text: UiKey | string, raw = false): string =>
      `<option value="${value}" ${raw ? '' : `data-text="${text}"`}>${raw ? text : ''}</option>`;
    const check = (key: string, text: UiKey): string => `<label class="check"><input type="checkbox" data-key="${key}" /> <span data-text="${text}"></span></label>`;
    const number = (key: string, text: UiKey, min: number, max: number): string =>
      `<label class="field inline"><span data-text="${text}"></span><input class="number" type="number" min="${min}" max="${max}" step="1" data-key="${key}" /></label>`;
    const color = (key: string, text: UiKey): string => `<label class="field inline"><span data-text="${text}"></span><input type="color" data-key="${key}" /></label>`;
    const tabs = TABS.map(
      (tab, index) =>
        `<button type="button" role="tab" id="tab-${tab.id}" aria-controls="panel-${tab.id}" aria-selected="${index === 0}" tabindex="${index === 0 ? 0 : -1}" data-text="${tab.text}"></button>`,
    ).join('');
    const languages = SETTINGS_LANGUAGES.map((code) => `<option value="${code}" lang="${code}">${nativeLanguageNames[code]}</option>`).join('');
    const themes = THEMES.map((theme) => `<label class="check"><input type="radio" name="theme" data-key="theme" value="${theme}" /> <span data-text="${THEME_TEXT[theme]}"></span></label>`).join('');
    const shapes = [0, 1, 2, 3, 4, 5, 6]
      .map((shape) => `<label class="shape-choice"><input type="radio" name="turtleShape" data-key="turtleShape" data-type="number" value="${shape}" /><svg class="shape-preview" viewBox="-24 -24 48 48" data-shape="${shape}"></svg><span>${shape}</span></label>`)
      .join('');
    const patterns = Array.from({ length: BORDER_PATTERNS }, (_unused, pattern) =>
      `<label class="pattern-choice"><input type="radio" name="borderPattern" data-key="borderPattern" data-type="number" value="${pattern}" /><span class="pattern-swatch" style='background-image:${borderTileUrl(pattern)}'></span></label>`,
    ).join('');
    const instruments = Array.from({ length: 128 }, (_unused, number) => `<option value="${number}" data-instrument="${number}"></option>`).join('');
    const highlightRows = HIGHLIGHT_KINDS.map(
      (kind) => `<tr><th scope="row" data-text="${HIGHLIGHT_TEXT[kind]}"></th>
        <td><input type="color" data-highlight-color="${kind}" /></td>
        <td><input type="checkbox" data-highlight-theme="${kind}" /></td>
        <td><input type="checkbox" data-key="highlight.${kind}.bold" /></td>
        <td><input type="checkbox" data-key="highlight.${kind}.italic" /></td>
        <td><input type="checkbox" data-key="highlight.${kind}.underline" /></td></tr>`,
    ).join('');
    return `
      <header class="panel-header"><h2 id="preferences-title" data-text="preferences.title"></h2></header>
      <div class="tabs" role="tablist">${tabs}</div>
      <section class="dialog-body tab-panel" role="tabpanel" id="panel-general" aria-labelledby="tab-general">
        <label class="field"><span data-text="preferences.language"></span><select data-key="language">${languages}</select></label>
        <fieldset><legend data-text="preferences.theme"></legend>${themes}</fieldset>
        <label class="field"><span data-text="preferences.speed"></span>
          <span class="range"><span data-text="preferences.speed.slow"></span><input type="range" min="0" max="10" step="1" data-key="drawingSpeed" /><span data-text="preferences.speed.fast"></span></span></label>
      </section>
      <section class="dialog-body tab-panel" role="tabpanel" id="panel-turtle" aria-labelledby="tab-turtle" hidden>
        <fieldset><legend data-text="preferences.turtle.shape"></legend><div class="shape-grid">${shapes}</div></fieldset>
        <p class="empty-note" data-text="preferences.defaultsNote"></p>
      </section>
      <section class="dialog-body tab-panel options" role="tabpanel" id="panel-options" aria-labelledby="tab-options" hidden>
        <div class="option-row">${color('screenColor', 'options.screenColor')}${color('penColor', 'options.penColor')}</div>
        <div class="option-row">${check('gridShown', 'options.grid')}${number('gridSize', 'options.gridSize', 2, 1000)}${color('gridColor', 'options.gridColor')}</div>
        <div class="option-row">${check('axesShown', 'options.axes')}${number('axisStep', 'options.axisStep', 2, 1000)}${color('axisColor', 'options.axisColor')}</div>
        <fieldset><legend data-text="options.border"></legend>
          <div class="option-row">
            <label class="check"><input type="radio" name="borderKind" data-key="borderKind" value="color" /> <span data-text="options.border.color"></span></label>
            <input type="color" data-border-color /><label class="check"><input type="checkbox" data-border-theme /> <span data-text="options.border.themeColor"></span></label>
          </div>
          <div class="option-row"><label class="check"><input type="radio" name="borderKind" data-key="borderKind" value="pattern" /> <span data-text="options.border.pattern"></span></label><div class="pattern-grid">${patterns}</div></div>
          <div class="option-row"><label class="check"><input type="radio" name="borderKind" data-key="borderKind" value="image" /> <span data-text="options.border.image"></span></label>
            <button type="button" class="button" data-choose-border data-text="options.border.choose"></button><span class="border-file empty-note"></span></div>
        </fieldset>
        <div class="option-row">${number('maxPenWidth', 'options.maxPenWidth', 1, 1000)}<label class="check"><input type="checkbox" data-pen-unlimited /> <span data-text="options.noLimit"></span></label></div>
        <div class="option-row">
          <label class="field inline"><span data-text="options.penShape"></span><select data-key="penShape" data-type="number">${option(0, 'options.penShape.square')}${option(1, 'options.penShape.round')}</select></label>
          <label class="field inline"><span data-text="options.quality"></span><select data-key="drawingQuality" data-type="number">${option(0, 'options.quality.normal')}${option(1, 'options.quality.high')}${option(2, 'options.quality.low')}</select></label>
          ${number('maxTurtles', 'options.maxTurtles', 1, 10000)}
        </div>
        <div class="option-row"><span class="field-label" data-text="options.drawingSize"></span>${number('drawingWidth', 'options.width', 10, 4000)}${number('drawingHeight', 'options.height', 10, 4000)}</div>
        <div class="option-row">${check('clearScreenOnEditorClose', 'options.clearScreen')}</div>
        <div class="option-row">${check('clearVariablesOnEditorClose', 'options.clearVariables')}</div>
        <div class="option-row">${number('tcpPort', 'options.tcpPort', 1, 65535)}</div>
        <p class="empty-note" data-text="preferences.defaultsNote"></p>
      </section>
      <section class="dialog-body tab-panel" role="tabpanel" id="panel-sound" aria-labelledby="tab-sound" hidden>
        <div class="option-row">
          <label class="field inline"><span data-text="sound.instrument"></span><select data-key="soundInstrument" data-type="number" class="instrument-list">${instruments}</select></label>
          <button type="button" class="button" data-try-sound data-text="sound.try"></button>
        </div>
        <p class="empty-note" data-text="sound.instrumentNote"></p>
        <label class="field"><span data-text="sound.output"></span><select data-key="midiOutput" class="midi-list"><option value="" data-text="sound.output.builtIn"></option></select></label>
        <p class="empty-note midi-none" data-text="sound.output.noDevices" hidden></p>
        <label class="field"><span data-text="sound.volume"></span><input type="range" min="0" max="100" step="5" data-key="soundVolume" /></label>
      </section>
      <section class="dialog-body tab-panel" role="tabpanel" id="panel-font" aria-labelledby="tab-font" hidden>
        <p class="dialog-text" data-text="font.intro"></p>
        <label class="field"><span data-text="font.name"></span><select data-key="codeFont" class="font-list" size="10"></select></label>
        ${number('codeFontSize', 'font.size', 8, 40)}
        <p class="font-sample">repeat 4 [forward 100 right 90] # 0123456789</p>
      </section>
      <section class="dialog-body tab-panel" role="tabpanel" id="panel-highlighter" aria-labelledby="tab-highlighter" hidden>
        ${check('syntaxHighlighting', 'highlight.enabled')}
        <table class="highlight-table"><thead><tr><th></th><th data-text="highlight.color"></th><th data-text="highlight.themeColor"></th>
          <th data-text="highlight.bold"></th><th data-text="highlight.italic"></th><th data-text="highlight.underline"></th></tr></thead><tbody>${highlightRows}</tbody></table>
        <button type="button" class="button" data-reset-highlight data-text="highlight.reset"></button>
      </section>
      <footer class="dialog-actions"><button class="button primary" type="button" data-close data-text="dialog.close"></button></footer>`;
  }

  /** The preview of each turtle shape, drawn as on the stage. */
  private drawTurtles(): void {
    for (const preview of this.dialog.querySelectorAll<SVGSVGElement>('.shape-preview')) {
      const group = document.createElementNS(SVG, 'g');
      group.append(createTurtleElement(Number(preview.dataset.shape), 40, true));
      preview.append(group);
    }
  }

  private update(change: Partial<Settings>): void {
    this.settings = { ...this.settings, ...change };
    void this.host.updateSettings(change);
  }

  /** A change to one highlight kind, keeping the others. */
  private updateHighlight(kind: HighlightKind, change: Partial<Settings['highlight'][HighlightKind]>): void {
    this.update({ highlight: { ...this.settings.highlight, [kind]: { ...this.settings.highlight[kind], ...change } } });
  }

  private wire(): void {
    const dialog = this.dialog;
    // Tabs, with the arrow keys moving between them.
    const tabs = [...dialog.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    const select = (tab: HTMLButtonElement): void => {
      for (const other of tabs) {
        const selected = other === tab;
        other.setAttribute('aria-selected', String(selected));
        other.tabIndex = selected ? 0 : -1;
        dialog.querySelector<HTMLElement>(`#${other.getAttribute('aria-controls')}`)!.hidden = !selected;
      }
      tab.focus();
      if (tab.id === 'tab-font') void this.loadFonts();
      if (tab.id === 'tab-sound') void this.loadMidiOutputs();
    };
    for (const tab of tabs) {
      tab.addEventListener('click', () => select(tab));
      tab.addEventListener('keydown', (event) => {
        const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 1, ArrowUp: -1 }[event.key];
        if (step === undefined) return;
        event.preventDefault();
        const rightToLeft = getComputedStyle(dialog).direction === 'rtl' && (event.key === 'ArrowRight' || event.key === 'ArrowLeft');
        select(tabs[(tabs.indexOf(tab) + (rightToLeft ? -step : step) + tabs.length) % tabs.length]!);
      });
    }
    // Plain settings.
    for (const control of dialog.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-key]')) {
      control.addEventListener('change', () => {
        const key = control.dataset.key!;
        let value: unknown;
        if (control instanceof HTMLInputElement && control.type === 'checkbox') value = control.checked;
        else if (control instanceof HTMLInputElement && (control.type === 'number' || control.type === 'range')) value = Number(control.value);
        else if (control.dataset.type === 'number') value = Number(control.value);
        else value = control.value;
        if (key.startsWith('highlight.')) {
          const [, kind, property] = key.split('.') as [string, HighlightKind, 'bold' | 'italic' | 'underline'];
          this.updateHighlight(kind, { [property]: value as boolean });
        } else this.update({ [key]: value } as Partial<Settings>);
      });
    }
    // Highlight colours: a colour of one's own, or the theme's.
    for (const input of dialog.querySelectorAll<HTMLInputElement>('[data-highlight-color]')) {
      input.addEventListener('change', () => this.updateHighlight(input.dataset.highlightColor as HighlightKind, { color: input.value }));
    }
    for (const box of dialog.querySelectorAll<HTMLInputElement>('[data-highlight-theme]')) {
      box.addEventListener('change', () => {
        const kind = box.dataset.highlightTheme as HighlightKind;
        const picker = dialog.querySelector<HTMLInputElement>(`[data-highlight-color="${kind}"]`)!;
        this.updateHighlight(kind, { color: box.checked ? '' : picker.value });
      });
    }
    dialog.querySelector('[data-reset-highlight]')!.addEventListener('click', () => this.update({ highlight: DEFAULT_SETTINGS.highlight }));
    // The border: a colour of one's own or the theme's, a pattern, or a picture.
    const borderColor = dialog.querySelector<HTMLInputElement>('[data-border-color]')!;
    const borderTheme = dialog.querySelector<HTMLInputElement>('[data-border-theme]')!;
    borderColor.addEventListener('change', () => this.update({ borderKind: 'color', borderColor: borderColor.value }));
    borderTheme.addEventListener('change', () => this.update({ borderKind: 'color', borderColor: borderTheme.checked ? '' : borderColor.value }));
    for (const radio of dialog.querySelectorAll<HTMLInputElement>('input[name="borderPattern"]')) radio.addEventListener('change', () => this.update({ borderKind: 'pattern' }));
    dialog.querySelector('[data-choose-border]')!.addEventListener('click', () => {
      void this.host.chooseBorderImage(this.t('options.border.chooseTitle'), [{ name: this.t('file.filter.images'), extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp'] }]);
    });
    // The pen width limit, or none (-1).
    const unlimited = dialog.querySelector<HTMLInputElement>('[data-pen-unlimited]')!;
    const width = dialog.querySelector<HTMLInputElement>('[data-key="maxPenWidth"]')!;
    unlimited.addEventListener('change', () => this.update({ maxPenWidth: unlimited.checked ? -1 : Math.max(1, Number(width.value) || 100) }));
    dialog.querySelector('[data-try-sound]')!.addEventListener('click', () => this.sound.tryInstrument(this.settings.soundInstrument));
    dialog.querySelector('[data-close]')!.addEventListener('click', () => dialog.close());
  }

  /** The instrument names, numbered as `setinstrument` numbers them (6.15). */
  private showInstruments(): void {
    for (const option of this.dialog.querySelectorAll<HTMLOptionElement>('[data-instrument]')) {
      const number = Number(option.dataset.instrument);
      option.text = `${number}  ${this.t(`instrument.${number}` as UiKey)}`;
    }
  }

  /** Lists the connected MIDI outputs each time the Sound tab opens; a saved one that is absent stays listed. */
  private async loadMidiOutputs(): Promise<void> {
    const list = this.dialog.querySelector<HTMLSelectElement>('.midi-list')!;
    const names = await this.sound.midiOutputs().catch(() => [] as readonly string[]);
    const shown = [...new Set([...names, ...(this.settings.midiOutput ? [this.settings.midiOutput] : [])])];
    list.replaceChildren(list.options[0]!, ...shown.map((name) => new Option(name, name)));
    list.value = this.settings.midiOutput;
    this.dialog.querySelector<HTMLElement>('.midi-none')!.hidden = names.length > 0;
  }

  /** Shows one tab, as when its name is clicked. */
  selectTab(id: string): void {
    this.dialog.querySelector<HTMLButtonElement>(`#tab-${id}`)?.click();
  }

  close(): void {
    if (this.dialog.open) this.dialog.close();
  }

  /** Lists the system's fonts, numbered as `setfontname` numbers them (6.4). */
  private async loadFonts(): Promise<void> {
    if (this.fontsLoaded) return;
    this.fontsLoaded = true;
    const list = this.dialog.querySelector<HTMLSelectElement>('.font-list')!;
    const families = await this.fonts();
    list.replaceChildren(new Option(this.t('font.default'), ''), ...families.map((family, index) => new Option(`${index}  ${family}`, family)));
    list.value = this.settings.codeFont;
  }

  setLanguage(t: Translator): void {
    this.t = t;
    applyTexts(this.dialog, t);
    this.showInstruments();
    const first = this.dialog.querySelector<HTMLSelectElement>('.font-list')?.options[0];
    if (first && first.value === '') first.text = t('font.default');
  }

  show(settings: Settings): void {
    this.refresh(settings, true);
    if (!this.dialog.open) this.dialog.showModal();
  }

  /** Puts the settings into the controls; while the dialog is open, it follows changes made elsewhere. */
  refresh(settings: Settings, force = false): void {
    this.settings = settings;
    if (!force && !this.dialog.open) return;
    const dialog = this.dialog;
    for (const control of dialog.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-key]')) {
      const key = control.dataset.key!;
      const value: unknown = key.startsWith('highlight.')
        ? (() => {
            const [, kind, property] = key.split('.') as [string, HighlightKind, 'bold' | 'italic' | 'underline'];
            return settings.highlight[kind][property];
          })()
        : settings[key as keyof Settings];
      if (control instanceof HTMLInputElement && control.type === 'checkbox') control.checked = value === true;
      else if (control instanceof HTMLInputElement && control.type === 'radio') control.checked = String(value) === control.value;
      else if (key === 'maxPenWidth') control.value = String(value === -1 ? 100 : value);
      else control.value = String(value ?? '');
    }
    const computed = getComputedStyle(document.documentElement);
    const themeColor = (token: string): string => toHex(computed.getPropertyValue(`--syntax-${token}`).trim() || '#808080');
    for (const kind of HIGHLIGHT_KINDS) {
      const style = settings.highlight[kind];
      const token = kind === 'operand' ? 'word' : kind;
      dialog.querySelector<HTMLInputElement>(`[data-highlight-color="${kind}"]`)!.value = style.color || themeColor(token);
      dialog.querySelector<HTMLInputElement>(`[data-highlight-theme="${kind}"]`)!.checked = style.color === '';
    }
    dialog.querySelector<HTMLInputElement>('[data-border-theme]')!.checked = settings.borderColor === '';
    dialog.querySelector<HTMLInputElement>('[data-border-color]')!.value = settings.borderColor || toHex(computed.getPropertyValue('--stage').trim() || '#e4e8ee');
    dialog.querySelector<HTMLInputElement>('[data-pen-unlimited]')!.checked = settings.maxPenWidth === -1;
    dialog.querySelector<HTMLInputElement>('[data-key="maxPenWidth"]')!.disabled = settings.maxPenWidth === -1;
    dialog.querySelector('.border-file')!.textContent = settings.borderImage.split(/[\\/]/).pop() ?? '';
  }
}

/** A CSS colour such as `rgb(31 111 139)` or `#1f6f8b` as `#rrggbb`, for colour inputs. */
function toHex(color: string): string {
  if (/^#[0-9a-f]{6}$/i.test(color)) return color;
  const probe = document.createElement('span');
  probe.style.color = color;
  document.body.append(probe);
  const resolved = getComputedStyle(probe).color;
  probe.remove();
  const parts = resolved.match(/\d+/g)?.slice(0, 3).map(Number) ?? [128, 128, 128];
  return `#${parts.map((part) => part.toString(16).padStart(2, '0')).join('')}`;
}
