// SPDX-License-Identifier: Apache-2.0
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { answerMessageBox, answerOpenDialog, answerSaveDialog, launch, type RunningApp } from './app';

/**
 * Interface tests of section 12.5: menus, the editor, files, preferences and
 * the Arabic layout, in the built Electron app. Native file dialogs and
 * message boxes are answered from the main process, as a user would answer
 * them.
 */

let xlogo: RunningApp;

test.afterEach(async () => {
  await xlogo?.close();
});

test('starts in French, with French menus and its own settings folder', async () => {
  xlogo = await launch();
  await expect(xlogo.page.locator('html')).toHaveAttribute('lang', 'fr');
  const menus = await xlogo.app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.items.map((item) => item.label));
  expect(menus).toEqual(['Fichier', 'Édition', 'Outils', 'Aide']);
  const userData = await xlogo.app.evaluate(({ app }) => app.getPath('userData'));
  expect(userData.toLowerCase()).toBe(xlogo.folder.toLowerCase());
});

test('runs commands, keeps styled text and words errors in French', async () => {
  xlogo = await launch();
  await xlogo.run('ecris 2 + 3');
  await xlogo.run('fixecouleurtexte [200 0 0] ecris "rouge fixecouleurtexte [0 0 0]');
  await xlogo.run('avz 10');
  const lines = await xlogo.history();
  expect(lines).toContain('5');
  expect(lines).toContain('Je ne sais pas faire avz.');
  await expect(xlogo.page.locator('#history .line span', { hasText: 'rouge' })).toHaveCSS('color', 'rgb(200, 0, 0)');
  // Up recalls the last command.
  await xlogo.page.locator('#command').press('ArrowUp');
  await expect(xlogo.page.locator('#command')).toHaveValue('avz 10');
});

test('the editor saves procedures and a main command that Play runs', async () => {
  xlogo = await launch();
  const { page } = xlogo;
  await page.keyboard.press('Alt+E');
  const editor = page.locator('.editor-panel');
  await expect(editor).toBeVisible();
  await editor.locator('.cm-content').click();
  await page.keyboard.type('pour carre :c\nrepete 4 [av :c td 90]\nfin\npour salut\necris "bonjour\nfin');
  await editor.locator('.main-command input').fill('salut');
  await page.keyboard.press('Alt+Q');
  await expect(editor).toBeHidden();
  await expect(page.locator('#play')).toBeEnabled();
  await page.locator('#play').click();
  await expect.poll(() => xlogo.history()).toContain('bonjour');
  // A procedure named like a command is refused, and the editor stays open.
  await page.keyboard.press('Alt+E');
  await editor.locator('.cm-content').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('\npour av\nfin');
  await editor.locator('[data-action="save"]').click();
  await expect(editor.locator('.editor-problem')).toContainText('av');
  await expect(editor).toBeVisible();
  await page.keyboard.press('Alt+C');
  await expect(editor).toBeHidden();
});

test('File, Save as and Open go through the dialogs; New asks first', async () => {
  xlogo = await launch();
  const file = path.join(xlogo.folder, 'maison.lgo');
  await xlogo.run('def "maison [[] [ecris "toit]]');
  await answerSaveDialog(xlogo.app, file);
  await xlogo.menu('saveAs');
  await expect.poll(() => xlogo.page.title()).toBe('maison.lgo – XLogo-Next');
  expect(readFileSync(file, 'utf8')).toContain('pour maison');
  await xlogo.menu('new');
  await xlogo.page.locator('dialog[open] button[value="ok"]').click();
  await xlogo.run('ecris procedures');
  // An empty line holds a zero-width space, so that it keeps its height.
  expect((await xlogo.history()).at(-1)?.replace(/\u200b/g, '')).toBe('');
  await answerOpenDialog(xlogo.app, [file]);
  await xlogo.menu('open');
  await xlogo.run('maison');
  expect(await xlogo.history()).toContain('toit');
});

test('saves the history as RTF and the drawing as PNG', async () => {
  xlogo = await launch();
  await xlogo.run('fixecouleurtexte [0 128 0] ecris "vert repete 4 [av 100 td 90]');
  const rtf = path.join(xlogo.folder, 'historique.rtf');
  await answerSaveDialog(xlogo.app, rtf);
  await xlogo.menu('textSaveAs');
  await expect.poll(() => (existsSync(rtf) ? readFileSync(rtf, 'utf8').slice(0, 6) : '')).toBe('{\\rtf1');
  expect(readFileSync(rtf, 'utf8')).toContain('\\red0\\green128\\blue0;');
  const png = path.join(xlogo.folder, 'dessin.png');
  await answerSaveDialog(xlogo.app, png);
  await xlogo.menu('captureSave');
  await expect.poll(() => (existsSync(png) ? readFileSync(png).subarray(1, 4).toString() : '')).toBe('PNG');
});

test('the interface refuses to write where the user did not choose', async () => {
  xlogo = await launch();
  const target = path.join(xlogo.folder, 'not-chosen.txt');
  const written = await xlogo.page.evaluate((file) => window.xlogoHost.writeFile(file, 'x'), target);
  expect(written).toBe(false);
});

test('Preferences change the theme; Arabic mirrors the window but not the drawing', async () => {
  xlogo = await launch();
  const { page } = xlogo;
  await xlogo.menu('preferences');
  const preferences = page.locator('dialog.preferences');
  await expect(preferences).toBeVisible();
  await preferences.locator('input[name="theme"][value="dark"]').check();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await preferences.locator('select[data-key="language"]').selectOption('ar');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('#stage')).toHaveAttribute('dir', 'ltr');
  await preferences.locator('[data-close]').click();
  const stage = await page.locator('#stage').boundingBox();
  const side = await page.locator('.side').boundingBox();
  expect(stage!.x).toBeGreaterThan(side!.x);
  const menus = await xlogo.app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.items.map((item) => item.label));
  expect(menus?.[0]).not.toBe('Fichier');
  await test.info().attach('arabic-layout', { body: await page.screenshot(), contentType: 'image/png' });
  const saved = JSON.parse(readFileSync(path.join(xlogo.folder, 'settings.json'), 'utf8')) as { language: string; theme: string };
  expect(saved).toMatchObject({ language: 'ar', theme: 'dark' });
});

test('the first run asks for the language, French chosen', async () => {
  xlogo = await launch({ settings: undefined });
  const dialog = xlogo.page.locator('dialog.first-run');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('input[value="fr"]')).toBeChecked();
  await expect(dialog.locator('.language-choice')).toHaveCount(10);
  await dialog.locator('.language-choice', { hasText: 'English' }).click();
  await dialog.locator('button[value="ok"]').click();
  await expect(xlogo.page.locator('html')).toHaveAttribute('lang', 'en');
  const menus = await xlogo.app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.items.map((item) => item.label));
  expect(menus).toEqual(['File', 'Edit', 'Tools', 'Help']);
});

test('Quit asks first; bye quits at once', async () => {
  xlogo = await launch();
  await answerMessageBox(xlogo.app, 1);
  await xlogo.menu('quit');
  await xlogo.page.waitForTimeout(500);
  expect(xlogo.page.isClosed()).toBe(false);
  const closed = xlogo.app.waitForEvent('close');
  await xlogo.page.locator('#command').fill('bye');
  // bye may close the window before the key press reports back.
  await xlogo.page
    .locator('#command')
    .press('Enter')
    .catch(() => {});
  await closed;
});

test('a program given on the command line loads, and -a runs it', async () => {
  const folder = path.join(test.info().outputDir);
  const { mkdirSync } = await import('node:fs');
  mkdirSync(folder, { recursive: true });
  const program = path.join(folder, 'etoile.lgo');
  writeFileSync(program, '# Commande principale: etoile\r\npour etoile\r\necris "brille\r\nfin\r\n');
  xlogo = await launch({ settings: { language: 'fr' }, args: ['-a', program] });
  await expect.poll(() => xlogo.history()).toContain('brille');
  await expect(xlogo.page.locator('#play')).toBeEnabled();
});

test('the manual opens with F1, searches, and Try it fills the command line or the editor', async () => {
  xlogo = await launch();
  const { page } = xlogo;
  await xlogo.menu('manual');
  const manual = page.locator('.manual-panel');
  await expect(manual).toBeVisible();
  await expect(manual.locator('.manual-sample pre').first()).toHaveText('avance 100');
  await manual.locator('.manual-search').fill('repète');
  await expect(manual.locator('.manual-results a').first()).toBeVisible();
  await manual.locator('.manual-search').fill('');
  // By id, not by title: titles change as the manual is translated.
  await manual.locator('.manual-nav a[data-anchor="group-6.8"]').click();
  await manual.locator('#command-sum [data-try]').click();
  await expect(manual).toBeHidden();
  await expect(page.locator('#command')).toHaveValue('ecris somme 3 4');
  await xlogo.menu('manual');
  await manual.locator('.manual-nav a[data-to="procedures"]').click();
  await manual.locator('.manual-sample [data-try]').first().click();
  await expect(page.locator('.editor-panel .cm-content')).toContainText('pour square');
});

test('Help > Translate changes a text at once, refuses a broken one, and exports the corrections', async () => {
  xlogo = await launch();
  const { page } = xlogo;
  await xlogo.menu('translate');
  const panel = page.locator('.translate-panel');
  await expect(panel).toBeVisible();
  const search = panel.locator('.manual-search');

  await search.fill('translate.title');
  const title = panel.locator('.translate-row[data-key="translate.title"]');
  await title.locator('textarea').fill('Corriger la traduction');
  await title.locator('[data-action="save"]').click();
  await expect(panel.locator('#translate-title')).toHaveText('Corriger la traduction');
  await expect(title.locator('.badge.corrected')).toBeVisible();

  await search.fill('toolbar.play.command');
  const play = panel.locator('.translate-row[data-key="toolbar.play.command"]');
  await play.locator('textarea').fill('Lance');
  await play.locator('[data-action="save"]').click();
  await expect(play.locator('.translate-problem')).toContainText('{command}');

  const file = path.join(xlogo.folder, 'corrections.json');
  await answerSaveDialog(xlogo.app, file);
  await panel.locator('[data-action="export"]').click();
  await expect(panel.locator('.translate-status')).toContainText('corrections.json');
  expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({
    format: 'xlogo-next-corrections',
    language: 'fr',
    corrections: { 'translate.title': 'Corriger la traduction' },
  });

  await search.fill('translate.title');
  await title.locator('[data-action="undo"]').click();
  await expect(panel.locator('#translate-title')).not.toHaveText('Corriger la traduction');
  await expect(title.locator('.badge.corrected')).toBeHidden();
});

test('polyview opens the 3D viewer with the recorded scene, and its lights change (5.4)', async () => {
  xlogo = await launch();
  // Two squares, two triangles each, and a line.
  await xlogo.run('perspective polydef repete 4 [av 100 td 90] polyfin cabre 90 polydef repete 4 [av 100 td 90] polyfin lignedef av 50 lignefin polyaf');
  await expect.poll(() => xlogo.app.windows().length).toBe(2);
  const viewer = xlogo.app.windows().find((window) => window.url().includes('viewer3d'))!;
  await expect(viewer.locator('body')).toHaveAttribute('data-triangles', '4');
  await expect(viewer.locator('body')).toHaveAttribute('data-lights', '2');
  await viewer.locator('[data-light="3"]').click();
  await viewer.locator('dialog[open] select').selectOption('ambient');
  await expect(viewer.locator('body')).toHaveAttribute('data-lights', '3');
  await viewer.keyboard.press('Escape');
  // polyview again refreshes the same window (decision D5).
  await xlogo.run('polydef repete 3 [av 100 td 120] polyfin polyaf');
  await expect(viewer.locator('body')).toHaveAttribute('data-triangles', '5');
  expect(xlogo.app.windows().length).toBe(2);
});

/** About a second of silent MP3: MPEG-1 layer III frames, 128 kbit/s, 44.1 kHz, mono, with empty audio data. */
function silentMp3(): Buffer {
  const frame = Buffer.alloc(417);
  frame.set([0xff, 0xfb, 0x90, 0xc0]);
  return Buffer.concat(Array.from({ length: 40 }, () => frame));
}

test('sequence and play reach the synthesiser and wait for the music; STOP silences it (6.15)', async () => {
  xlogo = await launch();
  const { page } = xlogo;
  const started = Date.now();
  await xlogo.run('seq [0.25 do re mi fa] joue ecris "fini');
  await expect.poll(() => xlogo.history(), { timeout: 30_000 }).toContain('fini');
  // Four notes of a quarter of a second: play waits for them (decision S2).
  expect(Date.now() - started).toBeGreaterThan(900);
  await expect(page.locator('body')).toHaveAttribute('data-sound-notes', '4');
  // A thirty-second note: STOP ends play at once.
  await page.locator('#command').fill('efseq seq [30 do] joue ecris "jamais');
  await page.locator('#command').press('Enter');
  await page.waitForTimeout(1500);
  await page.locator('#stop').click();
  await expect(page.locator('#status')).not.toHaveText(/…$/, { timeout: 3000 });
  expect(await xlogo.history()).not.toContain('jamais');
  // MP3 files play from the current directory; a missing one is an error.
  writeFileSync(path.join(xlogo.folder, 'silence.mp3'), silentMp3());
  await xlogo.run(`frep "${xlogo.folder.replace(/\\/g, '/')} jouemp3 "silence.mp3 stopmp3 ecris "mp3`);
  await expect.poll(() => xlogo.history()).toContain('mp3');
  await xlogo.run('jouemp3 "absent.mp3');
  await expect.poll(async () => (await xlogo.history()).some((line) => line.includes('absent.mp3'))).toBe(true);
});

test('Preferences > Sound lists the 128 instruments, and programs follow the chosen one (8.2)', async () => {
  xlogo = await launch();
  const { page } = xlogo;
  await xlogo.menu('preferences');
  await page.locator('#tab-sound').click();
  const instruments = page.locator('.instrument-list option');
  await expect(instruments).toHaveCount(128);
  await expect(instruments.nth(40)).toHaveText(/^40 /);
  await page.locator('.instrument-list').selectOption('73');
  await expect(page.locator('.midi-list option').first()).toHaveAttribute('value', '');
  await page.keyboard.press('Escape');
  await xlogo.run('ecris instr');
  await expect.poll(() => xlogo.history()).toContain('73');
  // A program's own choice wins over Preferences.
  await xlogo.run('finstr 12 ecris instr');
  await expect.poll(async () => (await xlogo.history()).at(-1)).toBe('12');
});

test('on-screen controls sit on the drawing, run their actions, and wait while a program runs (6.17)', async () => {
  xlogo = await launch();
  const { page } = xlogo;
  await xlogo.run('guibouton "b [Bonjour] guiaction "b [ecris "clic] guiposition "b [-100 100] guidessine "b');
  const button = page.locator('[data-control="b"]');
  await expect(button).toHaveText('Bonjour');
  await button.click();
  await expect.poll(() => xlogo.history()).toContain('clic');
  // A drop-down list runs the chosen item's instructions.
  await xlogo.run('guimenu "m [un deux] guiaction "m [[ecris "un] [ecris "deux]] guidessine "m');
  const menu = page.locator('[data-control="m"]');
  await expect(menu).toHaveValue('');
  await menu.selectOption('deux');
  await expect.poll(async () => (await xlogo.history()).at(-1)).toBe('deux');
  // A click while a program runs waits until it ends (decision G1).
  await page.locator('#command').fill('attends 90 ecris "fin');
  await page.locator('#command').press('Enter');
  await button.click();
  await expect.poll(async () => (await xlogo.history()).slice(-2), { timeout: 10_000 }).toEqual(['fin', 'clic']);
  // The control follows the zoom: its upper-left corner stays on its drawing point, here (-100, 100).
  const corner = async (): Promise<[number, number]> => {
    const box = (await button.boundingBox())!;
    return [box.x, box.y];
  };
  const before = await corner();
  for (let step = 0; step < 4; step++) await page.locator('[data-action="zoomIn"]').click();
  const after = await corner();
  expect(after).not.toEqual(before);
  const drawingPoint = await page.evaluate(([x, y]) => {
    const canvas = document.getElementById('drawing')!.getBoundingClientRect();
    return [((x - canvas.left) / canvas.width) * 1600 - 800, 500 - ((y - canvas.top) / canvas.height) * 1000];
  }, after);
  expect(Math.abs(drawingPoint[0]! + 100)).toBeLessThan(2);
  expect(Math.abs(drawingPoint[1]! - 100)).toBeLessThan(2);
  // clearscreen leaves controls; resetall removes them (decision G2).
  await xlogo.run('ve');
  await expect(button).toBeVisible();
  await xlogo.run('init');
  await expect(page.locator('.logo-control')).toHaveCount(0);
});

test('two XLogo-Next windows talk over the network: send, execute, chat and STOP (6.19, 9.3)', async () => {
  // Both on this computer, on loopback, so that no firewall prompt appears.
  const port = 42_000 + Math.floor(Math.random() * 2000);
  const settings = { language: 'fr', theme: 'light', tcpPort: port };
  const env = { XLOGO_NET_LOOPBACK: '1' };
  const listener = await launch({ settings, env });
  const sender = await launch({ settings, env });
  try {
    const listen = async (): Promise<void> => {
      await listener.page.locator('#command').fill('ecoutetcp');
      await listener.page.locator('#command').press('Enter');
      await expect(listener.page.locator('#network')).toBeVisible();
    };
    // sendtcp: the listener shows the data, the sender gets [OK].
    await listen();
    await sender.run('ecris envoietcp "127.0.0.1 [bonjour le monde]');
    await expect.poll(() => listener.history()).toContain('bonjour le monde');
    await expect(listener.page.locator('#network')).toBeHidden();
    await expect.poll(async () => (await sender.history()).at(-1)).toBe('OK');
    // executetcp: the procedures apply only while the instructions run (decision N1).
    await listen();
    await sender.page.keyboard.press('Alt+E');
    await sender.page.locator('.editor-panel .cm-content').click();
    await sender.page.keyboard.type('pour salut' + String.fromCharCode(10) + 'ecris "salut' + String.fromCharCode(10) + 'fin');
    await sender.page.keyboard.press('Alt+Q');
    await sender.run('executetcp "127.0.0.1 [salut salut]');
    await expect.poll(async () => (await listener.history()).filter((line) => line === 'salut').length).toBe(2);
    await listener.run('salut');
    await expect.poll(async () => (await listener.history()).at(-1)).toContain('salut.');
    // chattcp: both computers show the message in a chat window.
    await listen();
    await sender.run('chattcp "127.0.0.1 [Coucou !]');
    for (const app of [listener, sender]) {
      await expect.poll(() => app.app.windows().length).toBe(2);
      const chat = app.app.windows().find((window) => window.url().includes('chat'))!;
      await expect(chat.locator('.chat-message')).toHaveText('Coucou !');
    }
    // STOP ends the wait.
    await listen();
    await listener.page.locator('#stop').click();
    await expect(listener.page.locator('#network')).toBeHidden();
    await expect(listener.page.locator('#status')).not.toHaveText(/…$/);
    // Nobody listening: an error in the sender's language.
    await sender.run('ecris envoietcp "127.0.0.1 [personne]');
    await expect.poll(async () => (await sender.history()).at(-1)).toContain('127.0.0.1');
  } finally {
    await listener.close();
    await sender.close();
  }
});
