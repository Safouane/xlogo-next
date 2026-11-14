// SPDX-License-Identifier: Apache-2.0
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DEFAULT_SETTINGS, sanitizeSettings, type Settings, upgradeDefaults } from '@xlogo-next/host-api';

/**
 * The settings file, `settings.json` in the per-user `XLogo-Next` folder
 * (section 8.2). A missing or damaged file gives the defaults; unknown or
 * invalid fields are dropped. A file saved with older defaults takes the new
 * ones where it still had the old (`upgradeDefaults`).
 */
export class SettingsStore {
  private current: Settings;
  /** Whether a settings file existed at start; if not, this is the first run (7.1). */
  readonly existed: boolean;

  constructor(private readonly file: string) {
    let saved: unknown;
    try {
      saved = JSON.parse(readFileSync(file, 'utf8'));
    } catch {
      saved = undefined;
    }
    this.existed = saved !== undefined;
    this.current = { ...DEFAULT_SETTINGS, ...(this.existed ? upgradeDefaults(sanitizeSettings(saved)) : {}) };
  }

  static inFolder(folder: string): SettingsStore {
    return new SettingsStore(path.join(folder, 'settings.json'));
  }

  get settings(): Settings {
    return this.current;
  }

  /** Applies the valid part of a change and saves. Returns the settings now in force. */
  update(change: unknown): Settings {
    this.current = { ...this.current, ...sanitizeSettings(change) };
    const temporary = `${this.file}.tmp`;
    try {
      writeFileSync(temporary, JSON.stringify(this.current, null, 2), 'utf8');
      renameSync(temporary, this.file);
    } catch {
      // The settings stay in force for this session.
    }
    return this.current;
  }
}
