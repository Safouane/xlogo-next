// SPDX-License-Identifier: Apache-2.0
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, SETTINGS_LANGUAGES } from '@xlogo-next/host-api';
import { languageCodes } from '../../../packages/locales/src/build';
import { SettingsStore } from '../src/settings';

let folder = '';
afterEach(() => {
  if (folder) rmSync(folder, { recursive: true, force: true });
});
const newFolder = (): string => (folder = mkdtempSync(join(tmpdir(), 'xlogo-settings-')));

describe('settings', () => {
  it('starts in French with the defaults when there is no file', () => {
    const store = SettingsStore.inFolder(newFolder());
    expect(store.settings).toEqual(DEFAULT_SETTINGS);
    expect(store.settings.language).toBe('fr');
  });

  it('keeps valid saved values and drops the rest', () => {
    const dir = newFolder();
    writeFileSync(join(dir, 'settings.json'), JSON.stringify({ language: 'ar', theme: 'purple', separation: 2, extra: 1 }));
    expect(SettingsStore.inFolder(dir).settings).toEqual({ ...DEFAULT_SETTINGS, language: 'ar' });
  });

  it('survives a damaged file', () => {
    const dir = newFolder();
    writeFileSync(join(dir, 'settings.json'), '{ not json');
    expect(SettingsStore.inFolder(dir).settings).toEqual(DEFAULT_SETTINGS);
  });

  it('saves valid changes and ignores invalid ones', () => {
    const dir = newFolder();
    const store = SettingsStore.inFolder(dir);
    expect(store.update({ theme: 'dark', separation: 0.4, language: 'xx' })).toEqual({ ...DEFAULT_SETTINGS, theme: 'dark', separation: 0.4 });
    expect(JSON.parse(readFileSync(join(dir, 'settings.json'), 'utf8'))).toEqual({ ...DEFAULT_SETTINGS, theme: 'dark', separation: 0.4 });
    expect(SettingsStore.inFolder(dir).settings.theme).toBe('dark');
  });

  it('moves a file saved with the old defaults to smooth drawing at 1600 by 1000, once', () => {
    const dir = newFolder();
    writeFileSync(join(dir, 'settings.json'), JSON.stringify({ language: 'de', drawingQuality: 0, drawingWidth: 1000, drawingHeight: 1000 }));
    expect(SettingsStore.inFolder(dir).settings).toMatchObject({ language: 'de', drawingQuality: 1, drawingWidth: 1600, drawingHeight: 1000, defaultsVersion: 2 });
  });

  it('keeps sizes and qualities the user chose', () => {
    const dir = newFolder();
    writeFileSync(join(dir, 'settings.json'), JSON.stringify({ drawingQuality: 2, drawingWidth: 800, drawingHeight: 600 }));
    expect(SettingsStore.inFolder(dir).settings).toMatchObject({ drawingQuality: 2, drawingWidth: 800, drawingHeight: 600 });
    // After the upgrade, normal quality is the user's own choice and stays.
    const upgraded = newFolder();
    writeFileSync(join(upgraded, 'settings.json'), JSON.stringify({ drawingQuality: 0, drawingWidth: 1000, drawingHeight: 1000, defaultsVersion: 2 }));
    expect(SettingsStore.inFolder(upgraded).settings).toMatchObject({ drawingQuality: 0, drawingWidth: 1000 });
  });

  it('keeps well-formed translation corrections only', () => {
    const store = SettingsStore.inFolder(newFolder());
    const saved = store.update({
      translationCorrections: { fr: { 'menu.file': 'Fichiers', 'not a key': 'x', 'menu.edit': 3 }, xx: { 'menu.file': 'y' }, de: {} } as never,
    });
    expect(saved.translationCorrections).toEqual({ fr: { 'menu.file': 'Fichiers' } });
  });

  it('knows the same ten languages as the command tables', () => {
    expect([...SETTINGS_LANGUAGES].sort()).toEqual([...languageCodes].sort());
  });
});
