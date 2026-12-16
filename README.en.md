<p align="center">
  <a href="README.md"><img src="https://img.shields.io/badge/Fran%C3%A7ais-475569?style=for-the-badge" alt="Français" /></a>
  <a href="README.ar.md"><img src="https://img.shields.io/badge/%D8%A7%D9%84%D8%B9%D8%B1%D8%A8%D9%8A%D8%A9-475569?style=for-the-badge" alt="العربية" /></a>
  <a href="README.en.md"><img src="https://img.shields.io/badge/English-1f7a5c?style=for-the-badge" alt="English" /></a>
</p>

<p align="center">
  <img src="docs/assets/logo.svg" alt="XLogo-Next Logo" width="96" height="96" />
</p>

<h1 align="center">XLogo-Next</h1>

<p align="center">
  <strong>A modern, free, offline educational Logo programming environment for classrooms and home learning.</strong>
</p>

<p align="center">
  <a href="https://github.com/Safouane/xlogo-next/releases/latest/download/XLogo-Next-Setup-x64.exe">
    <img src="https://img.shields.io/badge/Download_for_Windows_(64--bit)-1f7a5c?style=for-the-badge&logo=windows&logoColor=white" alt="Download XLogo-Next for Windows" height="44" />
  </a>
</p>

<p align="center">
  <sub>Windows 10 &amp; Windows 11 (64-bit) &bull; Free &amp; Open Source &bull; Works Offline &bull; No Java Needed &bull; No GitHub Account Required</sub><br />
  <sub><a href="https://github.com/Safouane/xlogo-next/releases/latest">View the Releases page and all downloadable files</a></sub>
</p>

---

## Install XLogo-Next in 4 Easy Steps

**Never used GitHub before?** You do not need an account and you do not need to touch any code:

1. **Download the installer** by clicking the big green **Download for Windows** button above.
   *(Your browser will download `XLogo-Next-Setup-x64.exe` directly. You do not need to click GitHub's "Code" button.)*
2. **Open your Downloads folder** and double-click `XLogo-Next-Setup-x64.exe`.
3. **If Windows shows a blue security warning**, follow the note below.
4. **Follow the setup wizard**:
   - On a home or classroom PC with administrator rights, keep **For all users** selected.
   - If you do not have an administrator password, select **Only for me**.

Once installed, open **XLogo-Next** from your **Desktop** or **Start Menu**. On the first launch, choose your preferred language from the 10 built-in languages.

> [!NOTE]
> **Did Windows say "Windows protected your PC" (SmartScreen)?**
>
> That is expected: XLogo-Next is a free, open-source educational project and does not yet have a paid Microsoft code-signing certificate.
> To continue installing:
> 1. Click **More info** *(under the warning message)*.
> 2. Click **Run anyway**.

---

## Try Your First Drawing in 10 Seconds

After opening XLogo-Next (and choosing English), click the **command line** at the bottom right, type this, and press **Enter**:

```logo
repeat 4 [forward 100 right 90]
```

The turtle draws a square! Press **F1** (or open **Help → Manual**) for **8 interactive beginner lessons** with one-click **"Try it"** examples.

---

## Key Features

- **2D & 3D Turtle Graphics**: fast, smooth drawing canvas, 7 turtle shapes, multiple turtles, grid & axes, animation mode, region capture/print, and an **interactive 3D viewer** (configurable lighting, fog, and mouse orbit/zoom).
- **Built-in Music & Sound**: offline General MIDI synthesizer with 128 instruments plus MP3 playback.
- **Procedure Editor** (`Alt+E`): customizable syntax highlighting, find & replace, a main-command **Play** button, and an instant red **STOP** button.
- **Built-in Manual in 10 Languages** (`F1`): step-by-step lessons, interface guide, and searchable command reference.
- **Code Translator** (**Tools → Code translator**): automatically translates Logo programs between any of the 10 supported languages.
- **Classic XLogo Compatible**: double-click `.lgo` files to open them, optionally import settings from classic XLogo on first launch, and **no Java installation required**.
- **Built for Classrooms**: works 100% offline, Light / Dark / High-Contrast themes, and local classroom network commands (`listentcp`, `sendtcp`, `executetcp`, `chattcp`).

---

## Supported Languages

The entire interface, Logo command set, and built-in manual are available in **10 languages**:

| | | | | |
|---|---|---|---|---|
| Français *(French, default)* | العربية *(Arabic, full RTL)* | English | Deutsch *(German)* | Español *(Spanish)* |
| Italiano *(Italian)* | Português *(Brazilian)* | Català *(Catalan)* | Ελληνικά *(Greek)* | Magyar *(Hungarian)* |

You can switch languages at any time in **Tools → Preferences**.

---

## Frequently Asked Questions

- **Do I need Java?**
  No. Unlike classic XLogo, XLogo-Next is completely self-contained and does not require Java.
- **Does XLogo-Next require an Internet connection?**
  No. Once downloaded and installed, everything works offline (drawing, 3D viewer, music, manual, and code translator).
- **Which operating systems are supported?**
  **Windows 10 and Windows 11 (64-bit)**. macOS and Linux installers are not packaged yet.
- **How do I uninstall XLogo-Next?**
  Just like any Windows app: open **Settings → Apps → Installed apps**, search for **XLogo-Next**, and click **Uninstall**.

---

## Attribution & Licence

XLogo-Next takes inspiration from **XLogo** by **Loïc Le Coq**, and uses XLogo as its compatibility target. XLogo-Next is an independent reimplementation and contains none of the code of XLogo.

Licensed under **Apache-2.0**. See [LICENSE](LICENSE) and [NOTICE](NOTICE).

---

<details>
<summary><strong>For Developers (building, testing, and repository layout)</strong></summary>

### Prerequisites

- Node.js 24 (see [.nvmrc](.nvmrc))
- pnpm 12 (see `packageManager` in [package.json](package.json))

### Development Commands

```bash
pnpm install        # Install dependencies
pnpm run check      # Check SPDX headers, TypeScript types, and unit tests
pnpm run build      # Build renderer and Electron main process
pnpm run start      # Start the app in development
pnpm run e2e        # Run Playwright interface tests against the built app
pnpm run dist       # Build the Windows installer in apps/desktop/release
```

### Repository Layout

| Path | Responsibility |
|---|---|
| `packages/core` | Reader, compiler, Logo VM, command registry, errors (no DOM or Node dependencies). |
| `packages/locales` | Command tables, UI translations, compiled manual, and code translator for all 10 languages. |
| `packages/graphics` | Shared surface (`SharedArrayBuffer`), 2D rasterizer, 3D geometry, and turtle math. |
| `packages/sound` | Built-in MIDI synthesizer (`spessasynth_lib` + MuseScore General SoundFont), Web MIDI output, and MP3 playback. |
| `packages/host-api` | Typed boundary and validation between renderer/engine and Electron main process. |
| `packages/ui` | Renderer: drawing stage, engine worker, CodeMirror editor, Three.js 3D viewer, manual, preferences, and chat window. |
| `apps/desktop` | Electron main process, hardened preload, `app://` protocol, NSIS packaging, and CLI. |
| `docs` | Manual source, translations, and platform notes (see [docs/windows-support.md](docs/windows-support.md)). |
| `tools` | SPDX checks and manual builder. |
| `test-data` | Test Logo programs and compatibility reference data. |

### Publishing a Release

[.github/workflows/release.yml](.github/workflows/release.yml) automatically builds, tests, and publishes the Windows installer to GitHub Releases whenever a `v*` tag is pushed (for example `git tag v0.3.15 && git push origin v0.3.15`), or when triggered manually from **Actions → Release**.

</details>
