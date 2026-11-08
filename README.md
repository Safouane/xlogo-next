# XLogo-Next

An educational Logo environment for the classroom, written in TypeScript and
Electron. Windows 10 and 11 first; macOS and Linux from the same code.

**Status: first milestone.** This repository currently proves the stack on real
hardware. It contains an Electron shell, a Web Worker engine that runs a small
subset of Logo, pixel-buffer line drawing over `SharedArrayBuffer`, a CodeMirror
editor, a minimal Three.js scene, a performance benchmark, a diagnostics report
and a Windows installer. It is not yet a usable Logo environment.

## Attribution

XLogo-Next takes inspiration from XLogo by Loïc Le Coq, and uses XLogo as its
compatibility target. XLogo-Next is an independent reimplementation and contains
none of the code of XLogo.

## Licence

Apache-2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).

## Layout

| Path | Responsibility |
|---|---|
| `packages/core` | Reader, evaluator, command registry, errors. No DOM or Node dependencies. |
| `packages/locales` | Captured command tables. |
| `packages/graphics` | Shared surface, pixel buffer, line rasteriser, turtle maths. |
| `packages/sound` | Placeholder. |
| `packages/host-api` | The narrow interface between the interface and the host. |
| `packages/ui` | Renderer: stage, engine worker, editor, 3D viewer, benchmark scenarios. |
| `apps/desktop` | Electron main process, preload, packaging, command line. |
| `tools` | Repository checks and release scripts. |
| `test-data/XLogo-Next-Reference-Data` | Captured reference data, used as test data. |

## Develop

Needs Node 24 and pnpm 12.

```bash
pnpm install
```

```bash
pnpm check
```

```bash
pnpm build
```

```bash
pnpm start
```

```bash
pnpm dist
```

`pnpm dist` writes the Windows installer to `apps/desktop/release`.

## Benchmark

```
XLogo-Next.exe --benchmark [--benchmark-out=C:\path\report.json] [--benchmark-quick]
```

The run takes a minute or two. Keep the window visible and do not use the
computer during it. It writes a JSON report and a text summary, then exits.
Results count only on the reference laptop. See
[docs/reference-laptop.md](docs/reference-laptop.md) and
[docs/windows-support.md](docs/windows-support.md).
