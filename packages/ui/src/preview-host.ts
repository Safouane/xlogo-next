// SPDX-License-Identifier: Apache-2.0
import { DEFAULT_SETTINGS, type HostApi, type MenuDescription, sanitizeSettings, type Settings } from '@xlogo-next/host-api';

/**
 * A stand-in for the Electron host, so the interface can be previewed in a
 * plain browser while it is developed (`pnpm --filter @xlogo-next/ui dev`).
 * It keeps settings in memory, takes `?lang=` and `?theme=` from the address,
 * and lists the native menu on the console. It is loaded only outside Electron.
 */
export function createPreviewHost(): HostApi {
  const query = new URLSearchParams(location.search);
  let settings: Settings = { ...DEFAULT_SETTINGS, ...sanitizeSettings({ language: query.get('lang'), theme: query.get('theme') }) };
  const settingsHandlers: ((settings: Settings) => void)[] = [];
  const menuHandlers: ((id: string) => void)[] = [];
  const unavailable = (): never => {
    throw new Error('Not available in the browser preview.');
  };
  const host: HostApi = {
    mark: () => {},
    open3d: () => Promise.resolve(undefined),
    close3d: () => Promise.resolve(),
    viewerOptions: () => Promise.resolve({}),
    viewerReport: () => {},
    onViewerScene: () => {},
    onBenchmarkStart: () => {},
    memorySection: unavailable,
    benchmarkDone: () => {},
    benchmarkFailed: (message) => console.error(message),
    files: () => Promise.resolve({ ok: false, key: 'error.fileAccess', detail: 'browser preview' }),
    net: () => Promise.resolve({ ok: false, key: 'error.network', detail: 'browser preview' }),
    chatLines: () => Promise.resolve([]),
    onChatLine: () => {},
    startup: () =>
      Promise.resolve({ settings, language: settings.language, version: 'preview', files: [], runMain: false, firstRun: query.has('firstRun'), oldSettings: false, layoutCheck: false }),
    updateSettings: (change) => {
      settings = { ...settings, ...sanitizeSettings(change) };
      for (const handler of settingsHandlers) handler(settings);
      return Promise.resolve(settings);
    },
    onSettingsChanged: (handler) => settingsHandlers.push(handler),
    setMenu: (menu: MenuDescription) => console.info('Menu:', menu.entries.map((entry) => entry.label).join(' | ')),
    editCommand: (command) => document.execCommand(command),
    onMenu: (handler) => menuHandlers.push(handler),
    openProgram: () => Promise.resolve(undefined),
    readProgram: (location) => Promise.resolve({ ok: false, location, detail: 'browser preview' }),
    choosePrograms: () => Promise.resolve([]),
    chooseSavePath: () => Promise.resolve(undefined),
    writeFile: () => Promise.resolve(false),
    copyImage: () => {},
    quit: () => console.info('bye'),
    onOpenFiles: () => {},
    importOldSettings: () => Promise.resolve({ found: false, imported: [] }),
    chooseBorderImage: () => Promise.resolve(undefined),
    borderImage: () => Promise.resolve(undefined),
  };
  // From the console: previewMenu('preferences').
  (window as unknown as { previewMenu: (id: string) => void }).previewMenu = (id) => menuHandlers.forEach((handler) => handler(id));
  return host;
}
