// SPDX-License-Identifier: Apache-2.0
// Renders the native splash image at 1x and 2x. Run with: electron scripts/render-splash.cjs
// The PNGs are committed, so this runs only when the splash design changes.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const WIDTH = 420;
const HEIGHT = 260;

const page = (scale) => `<!doctype html><html><head><meta charset="utf-8"><style>
html, body { margin: 0; width: ${WIDTH * scale}px; height: ${HEIGHT * scale}px; overflow: hidden; }
body { zoom: ${scale}; background: #f6f7f9; color: #1c2430; font: 600 22px "Segoe UI", system-ui, sans-serif; }
.card { box-sizing: border-box; width: ${WIDTH}px; height: ${HEIGHT}px; border: 1px solid #d5dbe3;
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; }
svg { width: 72px; height: 72px; }
small { font-weight: 400; font-size: 13px; color: #5a6677; }
</style></head><body><div class="card">
<svg viewBox="0 0 24 24"><path d="M12 2.5 20 21l-8-4-8 4z" fill="#1f7a5c"/></svg>
XLogo-Next<small>Starting…</small></div></body></html>`;

async function render(scale, file) {
  const window = new BrowserWindow({
    width: WIDTH * scale,
    height: HEIGHT * scale,
    useContentSize: true,
    show: false,
    webPreferences: { offscreen: true },
  });
  await window.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(page(scale))}`);
  await new Promise((resolve) => setTimeout(resolve, 400));
  const image = await window.webContents.capturePage({ x: 0, y: 0, width: WIDTH * scale, height: HEIGHT * scale });
  fs.writeFileSync(file, image.toPNG());
  const size = image.getSize();
  console.log(`${path.basename(file)}: ${size.width} x ${size.height}`);
  window.destroy();
}

// Closing the first render window must not end the app before the second.
app.on('window-all-closed', () => {});

app.whenReady().then(async () => {
  const folder = path.join(__dirname, '..', 'assets');
  fs.mkdirSync(folder, { recursive: true });
  await render(1, path.join(folder, 'splash.png'));
  await render(2, path.join(folder, 'splash@2x.png'));
  app.quit();
});
