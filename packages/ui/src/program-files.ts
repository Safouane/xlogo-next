// SPDX-License-Identifier: Apache-2.0
import type { HostApi, ProgramFile } from '@xlogo-next/host-api';
import type { Translator } from '@xlogo-next/locales';
import type { EngineClient } from './engine-client';
import { errorText } from './error-text';

/** What changes when a program is loaded, saved or cleared. */
export interface ProgramState {
  readonly procedures: readonly string[];
  readonly mainCommand: string;
}

export interface ProgramFilesDeps {
  readonly host: HostApi;
  readonly engine: EngineClient;
  readonly t: () => Translator;
  readonly status: (text: string) => void;
  readonly error: (text: string) => void;
  readonly confirm: (message: string, ok: string) => Promise<boolean>;
  readonly changed: (state: ProgramState) => void;
}

const fileName = (location: string): string => location.split(/[\\/]/).pop() ?? location;

/**
 * File, New, Open, Save and Save as for `.lgo` programs (sections 8.1 and
 * 9.1), and the program files of the command line. The window title shows
 * the current file.
 */
export class ProgramFiles {
  /** The file Save writes to; undefined until a program is opened or saved. */
  private path: string | undefined;

  constructor(private readonly deps: ProgramFilesDeps) {
    this.showTitle();
  }

  private filters() {
    return [{ name: this.deps.t()('file.filter.lgo'), extensions: ['lgo'] }];
  }

  private showTitle(): void {
    document.title = this.path ? `${fileName(this.path)} – XLogo-Next` : 'XLogo-Next';
  }

  async newProgram(): Promise<void> {
    const t = this.deps.t();
    if (!(await this.deps.confirm(t('file.new.confirm'), t('file.new.button')))) return;
    const reply = await this.deps.engine.request({ op: 'newWorkspace' });
    this.path = undefined;
    this.showTitle();
    this.deps.changed(reply);
  }

  async open(): Promise<void> {
    const file = await this.deps.host.openProgram(this.deps.t()('file.open.title'), this.filters());
    if (file) await this.loadFile(file, true);
  }

  /** Loads program files and URLs from the command line or a second launch. Returns whether all loaded. */
  async load(locations: readonly string[]): Promise<boolean> {
    let all = true;
    for (const location of locations) {
      const file = await this.deps.host.readProgram(location);
      all = (await this.loadFile(file, locations.length === 1 && !/^https?:/i.test(location))) && all;
    }
    return all;
  }

  private async loadFile(file: ProgramFile, remember: boolean): Promise<boolean> {
    const t = this.deps.t();
    if (!file.ok) {
      this.deps.error(t('file.openError', { location: file.location, detail: file.detail }));
      return false;
    }
    const reply = await this.deps.engine.request({ op: 'loadLgo', text: file.text });
    this.deps.changed(reply);
    if (!reply.ok) {
      this.deps.error(`${t('file.openError', { location: file.location, detail: '' })} ${errorText(t, reply)}`);
      return false;
    }
    if (remember) {
      this.path = file.location;
      this.showTitle();
    }
    this.deps.status(t('file.loaded', { name: fileName(file.location) }));
    return true;
  }

  async save(): Promise<void> {
    if (this.path) await this.write(this.path);
    else await this.saveAs();
  }

  async saveAs(): Promise<void> {
    const t = this.deps.t();
    const suggested = this.path ? fileName(this.path) : `${t('file.untitled')}.lgo`;
    const chosen = await this.deps.host.chooseSavePath(t('file.save.title'), this.filters(), suggested);
    if (chosen) await this.write(chosen);
  }

  private async write(target: string): Promise<void> {
    const t = this.deps.t();
    const reply = await this.deps.engine.request({ op: 'lgoText' });
    // Windows programs such as Notepad expect CRLF line ends.
    const text = String(reply.value ?? '').replace(/\r?\n/g, '\r\n');
    if (!(await this.deps.host.writeFile(target, text))) {
      this.deps.error(t('file.saveError', { name: fileName(target) }));
      return;
    }
    this.path = target;
    this.showTitle();
    this.deps.status(t('file.saved', { name: fileName(target) }));
  }
}
