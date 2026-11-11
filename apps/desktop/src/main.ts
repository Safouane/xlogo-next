// SPDX-License-Identifier: Apache-2.0
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  Menu,
  type MenuItemConstructorOptions,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
  screen,
  session,
  shell,
} from 'electron';
import { type BenchmarkScenarios, type FileReply, isFileRequest, type ViewerOptions, type ViewerReport } from '@xlogo-next/host-api';
import { APP_ORIGIN, handleAppScheme, registerAppScheme } from './app-protocol';
import { BenchmarkRun, defaultReportPath } from './benchmark';
import { parseCommandLine } from './cli';
import { performFileRequest } from './files';
import { collectDiagnostics, formatDiagnostics, saveDiagnostics } from './diagnostics';
import type { StartupTimes } from './report';
import { NativeSplash } from './splash';

const mainScriptAt = Date.now();
const commandLine = parseCommandLine(process.argv);
const benchmarkMode = commandLine.benchmark;
/** If the interface never reports itself usable, the main window is shown anyway after this. */
const REVEAL_FALLBACK_MS = 10_000;
/** Limits the V8 heap in renderer processes. Behaviour at the limit is core-language work. */
const ENGINE_HEAP_LIMIT_MB = 512;

let mainWindow: BrowserWindow | undefined;
let viewerWindow: BrowserWindow | undefined;
let viewerOptions: ViewerOptions = {};
let viewerReportResolver: ((report: ViewerReport | undefined) => void) | undefined;
let benchmark: BenchmarkRun | undefined;
let appReadyAt = 0;
let splash: NativeSplash | undefined;
let splashVisibleAt = 0;
let mainWindowShownAt = 0;
let usableAt = 0;
let coldStartLikely = true;

app.commandLine.appendSwitch('js-flags', `--max-old-space-size=${ENGINE_HEAP_LIMIT_MB}`);
// The network service runs inside the main process. The app loads nothing from the network,
// and a separate network process cost about 55 MB of the 2D memory budget (measured 2026-11-11).
app.commandLine.appendSwitch('enable-features', 'NetworkServiceInProcess2');
if (benchmarkMode) {
  // Windows reports a covered window as occluded, which would pause its frames.
  app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
}
registerAppScheme();

function isTrustedSender(event: IpcMainEvent | IpcMainInvokeEvent): boolean {
  return event.senderFrame?.url.startsWith(`${APP_ORIGIN}/`) ?? false;
}

function secureWebPreferences(): Electron.WebPreferences {
  return {
    preload: path.join(__dirname, 'preload.cjs'),
    contextIsolation: true,
    sandbox: true,
    nodeIntegration: false,
    nodeIntegrationInWorker: false,
    webSecurity: true,
    spellcheck: false,
    backgroundThrottling: !benchmarkMode,
  };
}

/** Confines a window to the bundled application. */
function lockDownNavigation(window: BrowserWindow): void {
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(`${APP_ORIGIN}/`)) event.preventDefault();
  });
}

function denyRemoteContent(): void {
  const { defaultSession } = session;
  defaultSession.webRequest.onBeforeRequest(
    { urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] },
    (_details, respond) => respond({ cancel: true }),
  );
  // Only the system font list (setfontname, section 6.4) is allowed, and only for the app's own pages.
  const fontsAllowed = (permission: string, origin: string): boolean => permission === 'local-fonts' && origin.startsWith(APP_ORIGIN);
  defaultSession.setPermissionRequestHandler((contents, permission, respond) => respond(fontsAllowed(permission, contents.getURL())));
  defaultSession.setPermissionCheckHandler((_contents, permission, origin) => fontsAllowed(permission, origin));
}

/** Tells a warm start from a cold one, using the last run recorded in the user-data folder. */
function readAndRecordLastRun(): void {
  const file = path.join(app.getPath('userData'), 'last-run.json');
  const bootedAt = Date.now() - os.uptime() * 1000;
  try {
    if (existsSync(file)) {
      const { at } = JSON.parse(readFileSync(file, 'utf8')) as { at: number };
      coldStartLikely = at < bootedAt;
    }
  } catch {
    coldStartLikely = true;
  }
  try {
    writeFileSync(file, JSON.stringify({ at: Date.now() }));
  } catch {
    // Only affects the cold-start label.
  }
}

function startupTimes(): StartupTimes {
  const createdAt = process.getCreationTime() ?? mainScriptAt;
  return {
    mainScriptMs: mainScriptAt - createdAt,
    appReadyMs: appReadyAt - createdAt,
    splashVisibleMs: splashVisibleAt - createdAt,
    nativeSplash: splash !== undefined,
    mainWindowShownMs: mainWindowShownAt - createdAt,
    usableMs: usableAt - createdAt,
    coldStartLikely,
    systemUptimeSeconds: os.uptime(),
    processPriority: os.getPriority(),
  };
}

function createMainWindow(): BrowserWindow {
  const { width, height } = screen.getPrimaryDisplay().workAreaSize;
  const window = new BrowserWindow({
    width: Math.min(1200, width),
    height: Math.min(760, height),
    minWidth: 800,
    minHeight: 500,
    show: false,
    title: 'XLogo-Next',
    backgroundColor: '#f6f7f9',
    webPreferences: secureWebPreferences(),
  });
  lockDownNavigation(window);
  // With the native splash up, the main window stays hidden until the interface is usable.
  window.once('ready-to-show', () => {
    if (splash) setTimeout(revealMainWindow, REVEAL_FALLBACK_MS);
    else revealMainWindow();
  });
  window.webContents.on('render-process-gone', (_event, details) => {
    void benchmark?.fail(`The renderer stopped: ${details.reason}`);
  });
  window.on('closed', () => {
    mainWindow = undefined;
    splash?.close();
    viewerWindow?.close();
  });
  void window.loadURL(`${APP_ORIGIN}/index.html`);
  return window;
}

function revealMainWindow(): void {
  if (!mainWindow || mainWindowShownAt !== 0) return;
  mainWindowShownAt = Date.now();
  if (splashVisibleAt === 0) splashVisibleAt = mainWindowShownAt;
  mainWindow.show();
  mainWindow.focus();
  splash?.close();
}

function open3d(options: ViewerOptions = {}): Promise<ViewerReport | undefined> {
  viewerOptions = options;
  if (viewerWindow) {
    viewerWindow.focus();
    return Promise.resolve(undefined);
  }
  const window = new BrowserWindow({
    width: 760,
    height: 560,
    title: 'XLogo-Next 3D',
    backgroundColor: '#10141a',
    webPreferences: secureWebPreferences(),
  });
  lockDownNavigation(window);
  window.setMenuBarVisibility(false);
  window.on('closed', () => {
    viewerWindow = undefined;
    viewerReportResolver?.(undefined);
    viewerReportResolver = undefined;
  });
  viewerWindow = window;
  void window.loadURL(`${APP_ORIGIN}/viewer3d.html`);
  if (options.benchmarkSeconds === undefined) return Promise.resolve(undefined);
  return new Promise((resolve) => {
    viewerReportResolver = resolve;
  });
}

async function showDiagnostics(): Promise<void> {
  const report = await collectDiagnostics();
  const text = formatDiagnostics(report);
  const file = await saveDiagnostics(report);
  const options: Electron.MessageBoxOptions = {
    type: 'info',
    title: 'Diagnostics',
    message: 'XLogo-Next diagnostics',
    detail: `${text}\r\nSaved to:\r\n${file}`,
    buttons: ['Copy', 'Open folder', 'Close'],
    defaultId: 2,
    cancelId: 2,
  };
  const { response } = mainWindow ? await dialog.showMessageBox(mainWindow, options) : await dialog.showMessageBox(options);
  if (response === 0) clipboard.writeText(text);
  if (response === 1) shell.showItemInFolder(file);
}

function showMessage(title: string, message: string, detail: string): void {
  const options: Electron.MessageBoxOptions = { type: 'info', title, message, detail, buttons: ['OK'] };
  if (mainWindow) void dialog.showMessageBox(mainWindow, options);
  else void dialog.showMessageBox(options);
}

function buildMenu(): void {
  const template: MenuItemConstructorOptions[] = [
    { label: 'File', submenu: [{ role: 'quit', label: 'Quit' }] },
    {
      label: 'Edit',
      submenu: [{ role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { type: 'separator' }, { role: 'selectAll' }],
    },
    { label: 'Tools', submenu: [{ label: '3D test scene', click: () => void open3d() }] },
    {
      label: 'Help',
      submenu: [
        { label: 'Diagnostics', click: () => void showDiagnostics() },
        {
          label: 'Licence',
          click: () =>
            showMessage(
              'Licence',
              'Apache License, Version 2.0',
              'XLogo-Next is licensed under the Apache License, Version 2.0. The full text is in LICENSE.txt in the installation folder.',
            ),
        },
        { type: 'separator' },
        {
          label: 'About',
          click: () =>
            showMessage(
              'About XLogo-Next',
              `XLogo-Next ${app.getVersion()}`,
              'XLogo-Next takes inspiration from XLogo by Loïc Le Coq, and uses XLogo as its compatibility target. XLogo-Next is an independent reimplementation and contains none of the code of XLogo.',
            ),
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function registerIpc(): void {
  ipcMain.on('startup:mark', (event, name: string) => {
    if (!isTrustedSender(event) || name !== 'usable' || usableAt !== 0) return;
    usableAt = Date.now();
    revealMainWindow();
    if (benchmark) event.sender.send('benchmark:start', { quick: commandLine.benchmarkQuick });
  });
  ipcMain.handle('viewer:open', (event, options?: ViewerOptions) => (isTrustedSender(event) ? open3d(options) : undefined));
  ipcMain.handle('viewer:close', (event) => {
    if (isTrustedSender(event)) viewerWindow?.close();
  });
  ipcMain.handle('viewer:options', () => viewerOptions);
  ipcMain.on('viewer:report', (event, report: ViewerReport) => {
    if (!isTrustedSender(event)) return;
    viewerReportResolver?.(report);
    viewerReportResolver = undefined;
  });
  ipcMain.handle('benchmark:section', (event, label: string) => (isTrustedSender(event) ? benchmark?.section(label) : undefined));
  ipcMain.on('benchmark:done', (event, scenarios: BenchmarkScenarios) => {
    if (isTrustedSender(event)) void benchmark?.complete(startupTimes(), scenarios);
  });
  ipcMain.on('benchmark:failed', (event, message: string) => {
    if (isTrustedSender(event)) void benchmark?.fail(message);
  });
  ipcMain.handle('files:request', (event, request: unknown): FileReply => {
    if (!isTrustedSender(event) || !isFileRequest(request)) return { ok: false, key: 'error.fileAccess', detail: 'refused' };
    return performFileRequest(request);
  });
}

async function writeDiagnosticsAndExit(file: string): Promise<void> {
  const report = await collectDiagnostics();
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(report, null, 2), 'utf8');
  app.exit(0);
}

void app.whenReady().then(() => {
  appReadyAt = Date.now();
  if (!commandLine.diagnosticsOut) {
    splash = NativeSplash.show();
    if (splash) splashVisibleAt = splash.shownAt;
  }
  readAndRecordLastRun();
  denyRemoteContent();
  handleAppScheme(path.join(__dirname, 'renderer'));
  buildMenu();
  registerIpc();
  if (commandLine.diagnosticsOut) {
    void writeDiagnosticsAndExit(commandLine.diagnosticsOut);
    return;
  }
  mainWindow = createMainWindow();
  if (benchmarkMode) {
    benchmark = new BenchmarkRun(commandLine.benchmarkQuick, commandLine.benchmarkOut ?? defaultReportPath(), mainWindow);
  }
});

app.on('window-all-closed', () => app.quit());
