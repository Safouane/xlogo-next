// SPDX-License-Identifier: Apache-2.0
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  ClipboardItem,
  Menu,
  type MenuItemConstructorOptions,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
  nativeTheme,
  screen,
  session,
  shell,
} from 'electron';
import {
  type BenchmarkScenarios,
  type FileReply,
  isFileRequest,
  isNetRequest,
  type ChatLine,
  type NetReply,
  type MAIN_MENU_IDS,
  type MenuDescription,
  type MenuEntry,
  type Settings,
  type StartupState,
  type ViewerOptions,
  type ViewerReport,
  type ViewerScene,
} from '@xlogo-next/host-api';
import { APP_ORIGIN, handleAppScheme, registerAppScheme } from './app-protocol';
import { BenchmarkRun, defaultReportPath } from './benchmark';
import { parseCommandLine } from './cli';
import { fetchBytes, performFileRequest } from './files';
import { chatTcp, executeTcp, Listener, sendTcp } from './net';
import { collectDiagnostics, formatDiagnostics, saveDiagnostics } from './diagnostics';
import type { StartupTimes } from './report';
import { hasOldSettings, importOldSettings } from './old-settings';
import { ChosenPaths, imageDataUrl, readProgram, sanitizeFilters } from './program-files';
import { SettingsStore } from './settings';
import { NativeSplash } from './splash';

const mainScriptAt = Date.now();
// Settings live in %APPDATA%\XLogo-Next (section 8.2), also when running from the repository.
app.setName('XLogo-Next');
mkdirSync(app.getPath('userData'), { recursive: true });
const settingsStore = SettingsStore.inFolder(app.getPath('userData'));
// `electron .` from the repository passes the app folder as well as Electron itself.
const commandLine = parseCommandLine(process.argv, app.isPackaged ? 1 : 2);
/** `-lang` sets the language of this launch only (section 9.2). */
const launchLanguage = commandLine.language ?? settingsStore.settings.language;
const benchmarkMode = commandLine.benchmark;
/** If the interface never reports itself usable, the main window is shown anyway after this. */
const REVEAL_FALLBACK_MS = 10_000;
/** Limits the V8 heap in renderer processes. Behaviour at the limit is core-language work. */
const ENGINE_HEAP_LIMIT_MB = 512;

let mainWindow: BrowserWindow | undefined;
let viewerWindow: BrowserWindow | undefined;
/** The chat window (6.19), opened on demand, and its conversation. */
let chatWindow: BrowserWindow | undefined;
const chatLines: ChatLine[] = [];
const listener = new Listener();
let viewerOptions: ViewerOptions = {};
let viewerReportResolver: ((report: ViewerReport | undefined) => void) | undefined;
let benchmark: BenchmarkRun | undefined;
let appReadyAt = 0;
let splash: NativeSplash | undefined;
let splashVisibleAt = 0;
let mainWindowShownAt = 0;
let usableAt = 0;
let coldStartLikely = true;
/** The texts of the dialogs the main process shows, in the interface's language. */
let mainTexts: MenuDescription['texts'] | undefined;
/** Set once the user has confirmed quitting, or `bye` asked to quit. */
let quitConfirmed = false;
const chosenPaths = new ChosenPaths();

// One main window (12.3): a second launch, as when a .lgo file is double-clicked, hands its files to the first.
const layoutMode = commandLine.layoutOut !== undefined;
const singleInstance = benchmarkMode || layoutMode || commandLine.diagnosticsOut !== undefined || app.requestSingleInstanceLock();
if (!singleInstance) app.quit();
app.on('second-instance', (_event, argv) => {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
  const second = parseCommandLine(argv, app.isPackaged ? 1 : 2);
  if (second.files.length > 0) mainWindow.webContents.send('files:open', second.files, second.runMain);
});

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
  // Only the system font list (setfontname, section 6.4) and MIDI output without system-exclusive
  // messages (Preferences > Sound, 8.2) are allowed, and only for the app's own pages.
  const fontsAllowed = (permission: string, origin: string): boolean =>
    (permission === 'local-fonts' || permission === 'midi') && (origin === APP_ORIGIN || origin.startsWith(`${APP_ORIGIN}/`));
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
    // Small enough for 1366 by 768 at 150 % scaling, whose work area is about 910 by 480 (section 7.1).
    minWidth: 640,
    minHeight: 420,
    show: false,
    title: 'XLogo-Next',
    backgroundColor: windowBackground(),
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
  // Quitting asks first (section 7.1), except during a benchmark or after `bye`.
  window.on('close', (event) => {
    if (quitConfirmed || benchmarkMode || layoutMode || !mainTexts) return;
    event.preventDefault();
    const texts = mainTexts;
    void dialog
      .showMessageBox(window, {
        type: 'question',
        title: texts.quitTitle,
        message: texts.quitMessage,
        buttons: [texts.quitButton, texts.cancel],
        defaultId: 0,
        cancelId: 1,
        noLink: true,
      })
      .then(({ response }) => {
        if (response !== 0) return;
        quitConfirmed = true;
        window.close();
      });
  });
  window.on('closed', () => {
    mainWindow = undefined;
    splash?.close();
    viewerWindow?.close();
    chatWindow?.close();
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

/** Opens the 3D viewer, or brings it forward with the new scene if it is open (`polyview`, decision D5). */
function open3d(options: ViewerOptions = {}): Promise<ViewerReport | undefined> {
  viewerOptions = options;
  if (viewerWindow) {
    if (options.scene) viewerWindow.webContents.send('viewer:scene', options.scene);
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

/** Shows a chat line, opening the chat window if it is closed (6.19, 12.3). */
function showChat(line: ChatLine): void {
  chatLines.push(line);
  if (chatWindow) {
    chatWindow.webContents.send('chat:line', line);
    chatWindow.showInactive();
    return;
  }
  const window = new BrowserWindow({
    width: 440,
    height: 480,
    minWidth: 320,
    minHeight: 240,
    title: 'XLogo-Next',
    backgroundColor: windowBackground(),
    webPreferences: secureWebPreferences(),
  });
  lockDownNavigation(window);
  window.setMenuBarVisibility(false);
  window.on('closed', () => {
    chatWindow = undefined;
  });
  chatWindow = window;
  void window.loadURL(`${APP_ORIGIN}/chat.html`);
}

/** The TCP port of the network commands: `-tcp_port` for this launch, or Preferences (9.2). */
const tcpPort = (): number => commandLine.tcpPort ?? settingsStore.settings.tcpPort;

/** One network operation of the engine's network commands (6.19, 9.3). */
async function performNetRequest(request: unknown): Promise<NetReply> {
  if (!isNetRequest(request)) return { ok: false, key: 'error.network', detail: 'refused' };
  switch (request.op) {
    case 'send':
      return sendTcp(request.computer, tcpPort(), request.data);
    case 'execute':
      return executeTcp(request.computer, tcpPort(), request.procedures, request.instructions);
    case 'chat': {
      const reply = await chatTcp(request.computer, tcpPort(), request.message);
      if (reply.ok) showChat({ direction: 'sent', computer: request.computer, message: request.message });
      return reply;
    }
    case 'listen': {
      // The end-to-end tests listen on loopback only, so that no firewall prompt appears.
      const reply = await listener.listen(tcpPort(), process.env.XLOGO_NET_LOOPBACK === '1' ? '127.0.0.1' : undefined);
      const exchange = reply.ok ? (reply.value as { kind: string; from: string; message?: string }) : undefined;
      if (exchange?.kind === 'chat') showChat({ direction: 'received', computer: exchange.from, message: exchange.message ?? '' });
      return reply;
    }
    case 'cancel':
      listener.cancel();
      return { ok: true, value: null };
  }
}

/** Native parts of the window follow the theme; high contrast is dark (section 11). */
function applyTheme(settings: Settings): void {
  nativeTheme.themeSource = settings.theme === 'system' ? 'system' : settings.theme === 'light' ? 'light' : 'dark';
  mainWindow?.setBackgroundColor(windowBackground());
}

function windowBackground(): string {
  const { theme } = settingsStore.settings;
  if (theme === 'highContrast') return '#000000';
  const dark = theme === 'dark' || (theme === 'system' && nativeTheme.shouldUseDarkColors);
  return dark ? '#15191f' : '#f6f7f9';
}

async function showDiagnostics(): Promise<void> {
  const texts = mainTexts;
  const report = await collectDiagnostics();
  const text = formatDiagnostics(report);
  const file = await saveDiagnostics(report);
  const options: Electron.MessageBoxOptions = {
    type: 'info',
    title: texts?.diagnosticsTitle ?? 'Diagnostics',
    message: texts?.diagnosticsHeading ?? 'XLogo-Next diagnostics',
    detail: `${text}\r\n${texts?.diagnosticsSavedTo ?? 'Saved to:'}\r\n${file}`,
    buttons: [texts?.diagnosticsCopy ?? 'Copy', texts?.diagnosticsOpenFolder ?? 'Open folder', texts?.close ?? 'Close'],
    defaultId: 2,
    cancelId: 2,
  };
  const { response } = mainWindow ? await dialog.showMessageBox(mainWindow, options) : await dialog.showMessageBox(options);
  if (response === 0) clipboard.writeText(text);
  if (response === 1) shell.showItemInFolder(file);
}

function showMessage(title: string, message: string, detail: string): void {
  const options: Electron.MessageBoxOptions = { type: 'info', title, message, detail, buttons: [mainTexts?.ok ?? 'OK'] };
  if (mainWindow) void dialog.showMessageBox(mainWindow, options);
  else void dialog.showMessageBox(options);
}

/** Menu entries the main process handles itself; every other id goes to the interface. */
function runMenuEntry(id: string): void {
  const texts = mainTexts;
  switch (id as (typeof MAIN_MENU_IDS)[number]) {
    case 'quit':
      mainWindow?.close();
      return;
    case 'diagnostics':
      void showDiagnostics();
      return;
    case 'licence':
      if (texts) showMessage(texts.licenceTitle, texts.licenceHeading, texts.licenceBody);
      return;
    case 'about':
      if (texts) showMessage(texts.aboutTitle, 'XLogo-Next', `${texts.aboutVersion}\r\n\r\n${texts.aboutAttribution}`);
      return;
    default:
      mainWindow?.webContents.send('menu:action', id);
  }
}

const SAFE_ACCELERATOR = /^(?:(?:CmdOrCtrl|Ctrl|Alt|Shift)\+)*(?:[A-Z0-9]|F\d{1,2}|Plus|-|=|Delete|Insert)$/;

/** Builds a native menu entry from the interface's description, keeping only known shapes. */
function toMenuItem(entry: MenuEntry): MenuItemConstructorOptions {
  if (entry.separator) return { type: 'separator' };
  const item: MenuItemConstructorOptions = { label: String(entry.label ?? '').slice(0, 80), enabled: entry.enabled !== false };
  if (entry.role && ['cut', 'copy', 'paste', 'selectAll'].includes(entry.role)) item.role = entry.role;
  if (entry.accelerator && SAFE_ACCELERATOR.test(entry.accelerator)) item.accelerator = entry.accelerator;
  if (Array.isArray(entry.submenu)) item.submenu = entry.submenu.slice(0, 40).map(toMenuItem);
  else if (!item.role && typeof entry.id === 'string') {
    const id = entry.id.slice(0, 60);
    // The id also lets the interface tests find the entry.
    item.id = id;
    item.click = () => runMenuEntry(id);
  }
  return item;
}

function setMenu(description: MenuDescription): void {
  mainTexts = description.texts;
  Menu.setApplicationMenu(Menu.buildFromTemplate(description.entries.slice(0, 10).map(toMenuItem)));
}

function registerIpc(): void {
  ipcMain.on('startup:mark', (event, name: string) => {
    if (!isTrustedSender(event) || name !== 'usable' || usableAt !== 0) return;
    usableAt = Date.now();
    revealMainWindow();
    if (benchmark) event.sender.send('benchmark:start', { quick: commandLine.benchmarkQuick });
    if (commandLine.layoutOut) {
      const folder = commandLine.layoutOut;
      // A failure still ends the check, with its reason, so the laptop's agent is not left waiting.
      runLayoutCheck(folder).catch(async (error: unknown) => {
        await mkdir(folder, { recursive: true }).catch(() => {});
        const detail = error instanceof Error ? (error.stack ?? error.message) : String(error);
        await writeFile(path.join(folder, `layout-${launchLanguage}-error.txt`), detail, 'utf8').catch(() => {});
        app.exit(1);
      });
    }
  });
  ipcMain.handle('viewer:open', (event, options?: ViewerOptions) => (isTrustedSender(event) ? open3d(options) : undefined));
  ipcMain.handle('viewer:close', (event) => {
    if (isTrustedSender(event)) viewerWindow?.close();
  });
  ipcMain.handle('viewer:options', (event) => (isTrustedSender(event) ? viewerOptions : {}));
  ipcMain.handle('net:request', (event, request: unknown) => (isTrustedSender(event) ? performNetRequest(request) : { ok: false, key: 'error.network', detail: 'refused' }));
  ipcMain.handle('chat:lines', (event) => (isTrustedSender(event) ? chatLines : []));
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
  ipcMain.handle('settings:startup', (event): StartupState | undefined =>
    isTrustedSender(event)
      ? {
          settings: settingsStore.settings,
          language: launchLanguage,
          version: app.getVersion(),
          files: commandLine.files,
          runMain: commandLine.runMain,
          // Benchmarks and the layout check never wait on the first-run dialog.
          firstRun: !settingsStore.existed && !benchmarkMode && !layoutMode,
          layoutCheck: layoutMode,
          oldSettings: hasOldSettings(),
        }
      : undefined,
  );
  ipcMain.handle('settings:update', (event, change: unknown) => {
    if (!isTrustedSender(event)) return settingsStore.settings;
    const settings = settingsStore.update(change);
    applyTheme(settings);
    for (const window of BrowserWindow.getAllWindows()) window.webContents.send('settings:changed', settings);
    return settings;
  });
  ipcMain.on('menu:set', (event, description: MenuDescription) => {
    if (isTrustedSender(event) && event.sender === mainWindow?.webContents && Array.isArray(description?.entries)) setMenu(description);
  });
  ipcMain.handle('program:open', async (event, title: unknown, filters: unknown) => {
    if (!isTrustedSender(event) || !mainWindow) return undefined;
    const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, { title: String(title ?? ''), filters: sanitizeFilters(filters), properties: ['openFile'] });
    if (canceled || !filePaths[0]) return undefined;
    // A program the user opened may be saved back to its file.
    chosenPaths.add(filePaths[0]);
    return readProgram(filePaths[0]);
  });
  ipcMain.handle('program:read', async (event, location: unknown) => {
    if (!isTrustedSender(event)) return undefined;
    const file = await readProgram(String(location));
    // A local program from the command line may be saved back to its file too.
    if (file.ok && !/^https?:/i.test(file.location)) chosenPaths.add(file.location);
    return file;
  });
  ipcMain.handle('program:choose', async (event, title: unknown, filters: unknown) => {
    if (!isTrustedSender(event) || !mainWindow) return [];
    const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
      title: String(title ?? ''),
      filters: sanitizeFilters(filters),
      properties: ['openFile', 'multiSelections'],
    });
    return canceled ? [] : filePaths;
  });
  ipcMain.handle('file:chooseSave', async (event, title: unknown, filters: unknown, defaultName: unknown) => {
    if (!isTrustedSender(event) || !mainWindow) return undefined;
    const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
      title: String(title ?? ''),
      filters: sanitizeFilters(filters),
      defaultPath: path.basename(String(defaultName ?? '')),
    });
    if (canceled || !filePath) return undefined;
    chosenPaths.add(filePath);
    return filePath;
  });
  ipcMain.handle('file:write', (event, target: unknown, data: unknown) => {
    if (!isTrustedSender(event)) return false;
    try {
      return chosenPaths.write(target, data);
    } catch {
      return false;
    }
  });
  ipcMain.on('clipboard:image', (event, png: unknown) => {
    if (isTrustedSender(event) && png instanceof Uint8Array) {
      void clipboard.write([new ClipboardItem({ 'image/png': new Blob([new Uint8Array(png)], { type: 'image/png' }) })]);
    }
  });
  ipcMain.handle('settings:importOld', (event) => {
    if (!isTrustedSender(event)) return { found: false, imported: [] };
    const found = importOldSettings();
    if (!found) return { found: false, imported: [] };
    const settings = settingsStore.update(found);
    applyTheme(settings);
    for (const window of BrowserWindow.getAllWindows()) window.webContents.send('settings:changed', settings);
    return { found: true, imported: Object.keys(found) };
  });
  ipcMain.handle('border:choose', async (event, title: unknown, filters: unknown) => {
    if (!isTrustedSender(event) || !mainWindow) return undefined;
    const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, { title: String(title ?? ''), filters: sanitizeFilters(filters), properties: ['openFile'] });
    const chosen = filePaths[0];
    const url = !canceled && chosen ? imageDataUrl(chosen) : undefined;
    if (!url || !chosen) return undefined;
    const settings = settingsStore.update({ borderImage: chosen, borderKind: 'image' });
    for (const window of BrowserWindow.getAllWindows()) window.webContents.send('settings:changed', settings);
    return url;
  });
  ipcMain.handle('border:read', (event) => {
    if (!isTrustedSender(event) || !settingsStore.settings.borderImage) return undefined;
    return imageDataUrl(settingsStore.settings.borderImage);
  });
  ipcMain.on('app:quit', (event) => {
    if (!isTrustedSender(event)) return;
    quitConfirmed = true;
    app.quit();
  });
  ipcMain.on('edit:command', (event, command: unknown) => {
    if (!isTrustedSender(event)) return;
    if (command === 'cut') event.sender.cut();
    else if (command === 'copy') event.sender.copy();
    else if (command === 'paste') event.sender.paste();
  });
  ipcMain.handle('files:request', (event, request: unknown): FileReply | Promise<FileReply> => {
    if (!isTrustedSender(event) || !isFileRequest(request)) return { ok: false, key: 'error.fileAccess', detail: 'refused' };
    if (request.op === 'fetchBytes') return fetchBytes(request.url);
    return performFileRequest(request);
  });
}

const pause = (milliseconds: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, milliseconds));

/**
 * The layout check (7.1): steps through the interface's views at the
 * window's first size and maximised, saving what the interface measured in
 * `layout.json` and a screenshot of each view, then quits.
 */
async function runLayoutCheck(folder: string): Promise<void> {
  const window = mainWindow;
  if (!window) return;
  await mkdir(folder, { recursive: true });
  const contents = window.webContents;
  await pause(1500);
  const display = screen.getDisplayMatching(window.getBounds());
  const firstBounds = window.getBounds();
  const steps = (await contents.executeJavaScript('window.xlogoLayoutSteps')) as string[];
  const results: unknown[] = [];
  for (const state of ['first-size', 'maximised'] as const) {
    if (state === 'maximised') {
      window.maximize();
      await pause(800);
    }
    for (const step of steps) {
      const measured = (await contents.executeJavaScript(`window.xlogoLayoutStep(${JSON.stringify(step)})`)) as Record<string, unknown>;
      const shot = await saveScreenshot(contents, folder, `${launchLanguage}-${state}-${step.replace(/[^a-z]+/gi, '-')}.png`);
      results.push({ state, ...measured, screenshot: shot.screenshot, problems: [...((measured.problems as unknown[] | undefined) ?? []), ...(shot.problems ?? [])] });
    }
  }
  await contents.executeJavaScript('window.xlogoLayoutStep("main")');
  results.push(...(await layoutCheckViewer(folder)));
  results.push(...(await layoutCheckChat(folder)));
  const report = {
    version: app.getVersion(),
    language: launchLanguage,
    display: { bounds: display.bounds, workArea: display.workArea, scaleFactor: display.scaleFactor },
    window: { first: firstBounds, maximised: window.getBounds(), minimum: window.getMinimumSize() },
    problems: results.reduce<number>((sum, step) => sum + ((step as { problems: unknown[] }).problems?.length ?? 0), 0),
    steps: results,
  };
  await writeFile(path.join(folder, `layout-${launchLanguage}.json`), JSON.stringify(report, null, 2), 'utf8');
  app.exit(0);
}

/**
 * Saves a screenshot of a window for the layout check. Capturing a window
 * that has just opened can wait without end, so each try is limited to five
 * seconds and the window is asked to repaint first. A screenshot that still
 * fails becomes a layout problem rather than a check that never finishes.
 */
async function saveScreenshot(contents: Electron.WebContents, folder: string, file: string): Promise<{ screenshot?: string; problems?: unknown[] }> {
  for (let attempt = 0; attempt < 3; attempt++) {
    contents.invalidate();
    // A capture can fail outright, or never answer: both count as a failed try.
    const image = await Promise.race([contents.capturePage().catch(() => undefined), pause(5000).then(() => undefined)]);
    if (image && !image.isEmpty()) {
      await writeFile(path.join(folder, file), image.toPNG());
      return { screenshot: file };
    }
  }
  return { problems: [{ element: 'window', problem: `no screenshot after three tries: ${file}` }] };
}

/** A small recorded scene for the layout check: a square and a point. */
const LAYOUT_SCENE: ViewerScene = {
  shapes: [
    { kind: 'polygon', vertices: [0, 0, 0, 255, 0, 0, 200, 0, 0, 255, 0, 0, 200, 200, 0, 255, 0, 0, 0, 200, 0, 255, 0, 0] },
    { kind: 'points', vertices: [100, 100, 100, 0, 0, 255] },
  ],
  labels: [],
};

/** The layout check of the chat window (6.19), with a message each way, at its first size and maximised. */
async function layoutCheckChat(folder: string): Promise<unknown[]> {
  showChat({ direction: 'received', computer: '192.168.1.20', message: 'Bonjour ! Voici mon dessin : un carré de 100 pas.' });
  showChat({ direction: 'sent', computer: '192.168.1.20', message: 'مرحبا! Danke schön. Ευχαριστώ.' });
  const chat = chatWindow;
  if (!chat) return [];
  const contents = chat.webContents;
  if (contents.isLoading()) {
    await new Promise<void>((resolve) => {
      contents.once('did-finish-load', () => resolve());
    });
  }
  for (let tries = 0; tries < 50 && !(await contents.executeJavaScript('Boolean(window.xlogoLayoutSteps)').catch(() => false)); tries++) await pause(200);
  const results: unknown[] = [];
  for (const state of ['first-size', 'maximised'] as const) {
    if (state === 'maximised') {
      chat.maximize();
      await pause(800);
    }
    const measured = (await contents.executeJavaScript('window.xlogoLayoutStep("chat")')) as Record<string, unknown>;
    const shot = await saveScreenshot(contents, folder, `${launchLanguage}-${state}-chat.png`);
    results.push({ state, ...measured, screenshot: shot.screenshot, problems: [...((measured.problems as unknown[] | undefined) ?? []), ...(shot.problems ?? [])] });
  }
  chat.close();
  return results;
}

/** The layout check of the 3D viewer and its dialogs, at the viewer's first size and maximised. */
async function layoutCheckViewer(folder: string): Promise<unknown[]> {
  await open3d({ scene: LAYOUT_SCENE });
  const viewer = viewerWindow;
  if (!viewer) return [];
  const contents = viewer.webContents;
  if (contents.isLoading()) {
    await new Promise<void>((resolve) => {
      contents.once('did-finish-load', () => resolve());
    });
  }
  for (let tries = 0; tries < 50 && !(await contents.executeJavaScript('Boolean(window.xlogoLayoutSteps)').catch(() => false)); tries++) await pause(200);
  const steps = (await contents.executeJavaScript('window.xlogoLayoutSteps')) as string[];
  const results: unknown[] = [];
  for (const state of ['first-size', 'maximised'] as const) {
    if (state === 'maximised') {
      viewer.maximize();
      await pause(800);
    }
    for (const step of steps) {
      const measured = (await contents.executeJavaScript(`window.xlogoLayoutStep(${JSON.stringify(step)})`)) as Record<string, unknown>;
      const shot = await saveScreenshot(contents, folder, `${launchLanguage}-${state}-${step.replace(/[^a-z]+/gi, '-')}.png`);
      results.push({ state, ...measured, screenshot: shot.screenshot, problems: [...((measured.problems as unknown[] | undefined) ?? []), ...(shot.problems ?? [])] });
    }
  }
  viewer.close();
  return results;
}

async function writeDiagnosticsAndExit(file: string): Promise<void> {
  const report = await collectDiagnostics();
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(report, null, 2), 'utf8');
  app.exit(0);
}

void app.whenReady().then(() => {
  if (!singleInstance) return;
  appReadyAt = Date.now();
  if (!commandLine.diagnosticsOut) {
    splash = NativeSplash.show();
    if (splash) splashVisibleAt = splash.shownAt;
  }
  readAndRecordLastRun();
  denyRemoteContent();
  handleAppScheme(path.join(__dirname, 'renderer'));
  applyTheme(settingsStore.settings);
  // The interface sends the menu in its language once it has loaded.
  Menu.setApplicationMenu(null);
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
app.on('before-quit', () => listener.cancel());
