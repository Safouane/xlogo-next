// SPDX-License-Identifier: Apache-2.0
import type { Translator, UiKey } from '@xlogo-next/locales';
import { applyTexts } from './i18n';
import { FOG_KINDS, type FogKind, type FogSetting, LIGHT_KINDS, type LightKind, type LightSetting, type Triple } from './viewer-lights';

/**
 * The light and fog dialogs of the 3D viewer (5.4). Changes show at once;
 * Close keeps them. Each type has a small diagram (section 11), a
 * placeholder drawn here until the artwork track replaces it (decision D7).
 */

const svg = (body: string): string =>
  `<svg viewBox="0 0 120 72" width="120" height="72" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
/** The lit object in every diagram: a small cube. */
const cube = '<path d="M74 34l14-7 14 7v16l-14 7-14-7z M74 34l14 7 14-7 M88 41v16"/>';

const LIGHT_DIAGRAMS: Record<LightKind, string> = {
  off: svg(`${cube}<path d="M30 20a9 9 0 1 1 0 18v6h-6v-6a9 9 0 0 1 6-18zM18 16l26 32" opacity="0.6"/>`),
  ambient: svg(`${cube}<circle cx="88" cy="42" r="26" stroke-dasharray="3 4"/><circle cx="88" cy="42" r="33" stroke-dasharray="2 5"/>`),
  directional: svg(`${cube}<path d="M14 18l50 22M14 30l50 22M14 42l50 22M58 35l6 5-8 1M58 47l6 5-8 1"/>`),
  point: svg(`${cube}<circle cx="30" cy="36" r="5"/><path d="M30 24v-8M30 48v8M18 36h-8M42 36h20M21 27l-6-6M39 45l6 6M21 45l-6 6M39 27l6-6"/>`),
  spot: svg(`${cube}<circle cx="20" cy="22" r="4"/><path d="M23 25l50 6M23 25l44 30M60 30l4 1-1 4" /><path d="M73 31a24 24 0 0 1-6 24" stroke-dasharray="2 3"/>`),
};

const FOG_DIAGRAMS: Record<FogKind, string> = {
  off: svg(`${cube}<path d="M10 60h50"/>`),
  linear: svg(`${cube}<path d="M10 60h50M10 60h12l26-30h12" /><path d="M22 64v-4M48 64v-4"/>`),
  uniform: svg(`${cube}<path d="M10 60h50M10 60c8-12 18-22 50-26"/>`),
};

interface Field {
  readonly name: string;
  readonly element: HTMLElement;
}

/** A labelled field: a colour, a number, or three numbers x, y, z. */
function field(name: string, label: UiKey, kind: 'color' | 'number' | 'triple', step = 1): Field {
  const element = document.createElement(kind === 'triple' ? 'fieldset' : 'label');
  element.className = kind === 'triple' ? 'viewer-triple' : 'field';
  element.dataset.field = name;
  if (kind === 'triple') {
    element.innerHTML = `<legend data-text="${label}"></legend>${['x', 'y', 'z']
      .map((axis, index) => `<label class="field inline"><span dir="ltr">${axis}</span><input class="number" type="number" step="${step}" name="${name}${index}" dir="ltr" /></label>`)
      .join('')}`;
  } else {
    element.innerHTML = `<span data-text="${label}"></span><input type="${kind}" name="${name}"${kind === 'number' ? ` class="number" step="${step}" dir="ltr"` : ''} />`;
  }
  return { name, element };
}

/** One dialog: a title, a diagram, the type, and the fields that type uses. */
abstract class SettingsDialog<K extends string> {
  protected readonly dialog: HTMLDialogElement;
  private readonly diagram: HTMLElement;
  protected readonly kind: HTMLSelectElement;
  private readonly fields: Field[];

  constructor(
    protected t: Translator,
    /** Takes the translator, since a subclass may not use `this` while the base class is still being built. */
    private readonly title: (t: Translator) => string,
    private readonly kinds: readonly K[],
    private readonly kindKey: (kind: K) => UiKey,
    fields: Field[],
    private readonly changed: () => void,
  ) {
    this.dialog = document.createElement('dialog');
    this.dialog.className = 'sheet-dialog viewer-dialog';
    this.dialog.innerHTML = `
      <form method="dialog">
        <header class="panel-header"><h2></h2></header>
        <div class="dialog-body">
          <div class="viewer-diagram" aria-hidden="true"></div>
          <label class="field"><span data-text="viewer.kind"></span><select name="kind"></select></label>
        </div>
        <div class="dialog-actions"><button class="button primary" value="close"><span data-text="dialog.close"></span></button></div>
      </form>`;
    this.diagram = this.dialog.querySelector('.viewer-diagram')!;
    this.kind = this.dialog.querySelector('select')!;
    this.fields = fields;
    const body = this.dialog.querySelector('.dialog-body')!;
    for (const entry of fields) body.append(entry.element);
    this.dialog.addEventListener('input', () => {
      this.read();
      this.show();
      this.changed();
    });
    document.body.append(this.dialog);
    this.setTranslator(t);
  }

  setTranslator(t: Translator): void {
    this.t = t;
    this.kind.innerHTML = this.kinds.map((kind) => `<option value="${kind}"></option>`).join('');
    this.kinds.forEach((kind, index) => {
      this.kind.options[index]!.textContent = t(this.kindKey(kind));
    });
    applyTexts(this.dialog, t);
    this.dialog.querySelector('h2')!.textContent = this.title(t);
    this.write();
    this.show();
  }

  open(): void {
    this.write();
    this.show();
    if (!this.dialog.open) this.dialog.showModal();
  }

  /** The fields the current type uses are shown; the others are hidden. */
  private show(): void {
    const kind = this.kind.value as K;
    const used = this.fieldsFor(kind);
    for (const entry of this.fields) entry.element.hidden = !used.includes(entry.name);
    this.diagram.innerHTML = this.diagramFor(kind);
  }

  protected value(name: string): number {
    const input = this.dialog.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
    const number = Number(input.value);
    return Number.isFinite(number) ? number : 0;
  }

  protected set(name: string, value: number | string): void {
    this.dialog.querySelector<HTMLInputElement>(`[name="${name}"]`)!.value = String(value);
  }

  protected triple(name: string): Triple {
    return [this.value(`${name}0`), this.value(`${name}1`), this.value(`${name}2`)];
  }

  protected setTriple(name: string, values: Triple): void {
    values.forEach((value, index) => this.set(`${name}${index}`, value));
  }

  protected abstract fieldsFor(kind: K): string[];
  protected abstract diagramFor(kind: K): string;
  /** Puts the setting into the fields. */
  protected abstract write(): void;
  /** Takes the fields into the setting. */
  protected abstract read(): void;
}

export class LightDialog extends SettingsDialog<LightKind> {
  constructor(
    t: Translator,
    readonly number: number,
    private readonly setting: LightSetting,
    changed: () => void,
  ) {
    super(
      t,
      (t) => t('viewer.light', { number }),
      LIGHT_KINDS,
      (kind) => `viewer.light.${kind}` as UiKey,
      [
        field('color', 'viewer.light.color', 'color'),
        field('position', 'viewer.light.position', 'triple', 10),
        field('direction', 'viewer.light.direction', 'triple', 0.1),
        field('angle', 'viewer.light.angle', 'number'),
      ],
      changed,
    );
  }

  protected fieldsFor(kind: LightKind): string[] {
    return { off: [], ambient: ['color'], directional: ['color', 'direction'], point: ['color', 'position'], spot: ['color', 'position', 'direction', 'angle'] }[kind];
  }

  protected diagramFor(kind: LightKind): string {
    return LIGHT_DIAGRAMS[kind];
  }

  protected write(): void {
    if (!this.setting) return;
    this.kind.value = this.setting.kind;
    this.set('color', this.setting.color);
    this.setTriple('position', this.setting.position);
    this.setTriple('direction', this.setting.direction);
    this.set('angle', this.setting.angle);
  }

  protected read(): void {
    this.setting.kind = this.kind.value as LightKind;
    this.setting.color = this.dialog.querySelector<HTMLInputElement>('[name="color"]')!.value;
    this.setting.position = this.triple('position');
    this.setting.direction = this.triple('direction');
    this.setting.angle = this.value('angle');
  }
}

export class FogDialog extends SettingsDialog<FogKind> {
  constructor(
    t: Translator,
    private readonly setting: FogSetting,
    changed: () => void,
  ) {
    super(
      t,
      (t) => t('viewer.fog'),
      FOG_KINDS,
      (kind) => `viewer.fog.${kind}` as UiKey,
      [field('start', 'viewer.fog.start', 'number', 10), field('end', 'viewer.fog.end', 'number', 10), field('density', 'viewer.fog.density', 'number', 0.0001)],
      changed,
    );
  }

  protected fieldsFor(kind: FogKind): string[] {
    return { off: [], linear: ['start', 'end'], uniform: ['density'] }[kind];
  }

  protected diagramFor(kind: FogKind): string {
    return FOG_DIAGRAMS[kind];
  }

  protected write(): void {
    if (!this.setting) return;
    this.kind.value = this.setting.kind;
    this.set('start', this.setting.start);
    this.set('end', this.setting.end);
    this.set('density', this.setting.density);
  }

  protected read(): void {
    this.setting.kind = this.kind.value as FogKind;
    this.setting.start = this.value('start');
    this.setting.end = this.value('end');
    this.setting.density = this.value('density');
  }
}
