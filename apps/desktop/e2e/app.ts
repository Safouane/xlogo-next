// SPDX-License-Identifier: Apache-2.0
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { _electron as electron, type ElectronApplication, expect, type Page } from '@playwright/test';

// Playwright loads the tests as CommonJS here, as the desktop package is.
const appFolder = path.resolve(__dirname, '..');

export interface RunningApp {
  readonly app: ElectronApplication;
  readonly page: Page;
  readonly folder: string;
  /** Types a command on the command line and waits for the program to finish. */
  run(command: string): Promise<void>;
  /** Clicks a native menu entry by its id, as a person would. */
  menu(id: string): Promise<void>;
  /** The history's lines, as shown. */
  history(): Promise<string[]>;
  close(): Promise<void>;
}

export interface LaunchOptions {
  /** Saved settings; without them the app starts as on a first run. */
  readonly settings?: Record<string, unknown>;
  readonly args?: readonly string[];
  /** Extra environment variables for the app. */
  readonly env?: Readonly<Record<string, string>>;
}

/** Starts XLogo-Next from the build, with its own settings folder. */
export async function launch(options: LaunchOptions = { settings: { language: 'fr', theme: 'light' } }): Promise<RunningApp> {
  const folder = mkdtempSync(path.join(tmpdir(), 'xlogo-e2e-'));
  if (options.settings) writeFileSync(path.join(folder, 'settings.json'), JSON.stringify(options.settings));
  const app = await electron.launch({
    args: [appFolder, `--user-data-dir=${folder}`, ...(options.args ?? [])],
    cwd: appFolder,
    ...(options.env ? { env: { ...(process.env as Record<string, string>), ...options.env } } : {}),
  });
  const page = await app.firstWindow();
  await expect(page.locator('#splash')).toHaveCount(0, { timeout: 30_000 });
  const running: RunningApp = {
    app,
    page,
    folder,
    async run(command) {
      const input = page.locator('#command');
      await input.fill(command);
      await input.press('Enter');
      await expect(page.locator('#status')).not.toHaveText(/…$/);
      await page.waitForTimeout(300);
    },
    async menu(id) {
      const found = await app.evaluate(({ Menu }, entry) => {
        const item = Menu.getApplicationMenu()?.getMenuItemById(entry);
        item?.click();
        return Boolean(item);
      }, id);
      expect(found, `menu entry ${id}`).toBe(true);
    },
    history: () => page.locator('#history .line').allInnerTexts(),
    async close() {
      // app.exit skips the quit confirmation, which a test checks on its own.
      await app.evaluate(({ app: electronApp }) => electronApp.exit(0)).catch(() => {});
      await app.close().catch(() => {});
      rmSync(folder, { recursive: true, force: true });
    },
  };
  return running;
}

/** Makes the next save dialog answer with this path, as if the user chose it. */
export function answerSaveDialog(app: ElectronApplication, file: string): Promise<void> {
  return app.evaluate(({ dialog }, chosen) => {
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath: chosen })) as typeof dialog.showSaveDialog;
  }, file);
}

/** Makes the next open dialog answer with these paths. */
export function answerOpenDialog(app: ElectronApplication, files: readonly string[]): Promise<void> {
  return app.evaluate(({ dialog }, chosen) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: chosen })) as typeof dialog.showOpenDialog;
  }, [...files]);
}

/** Makes native message boxes answer with this button. */
export function answerMessageBox(app: ElectronApplication, response: number): Promise<void> {
  return app.evaluate(({ dialog }, answer) => {
    dialog.showMessageBox = (async () => ({ response: answer, checkboxChecked: false })) as typeof dialog.showMessageBox;
  }, response);
}
