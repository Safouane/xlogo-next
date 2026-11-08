# Windows support

**Pinned:** Electron 45.2.3 (Chromium 156, Node 24.22).
**Oldest Windows build accepted by the installer:** 10240, the first release of
Windows 10.

## How the minimum was determined

Neither Electron nor Chromium publishes a minimum Windows 10 build. Electron
says only "Windows 10 and up". The figure comes from these checks, made on
8 November 2026:

| Evidence | Result |
|---|---|
| Electron and Chromium statements | Windows 10 or later, with no build number. Windows 7 and 8.1 were dropped in Electron 23. |
| libuv `SUPPORTED_PLATFORMS.md`, which Node inside Electron depends on | "Windows >= Windows 10", no build number. |
| PE header of `electron.exe` | Requires OS and subsystem version 10.0, so it cannot start on 8.1 or older. |
| Import tables of `electron.exe`, `ffmpeg.dll` and `vulkan-1.dll` | No static or delay-loaded import from a checklist of APIs known to need a later Windows 10 build. The newest found need only build 10240: `CompareObjectHandles`, `QueryUnbiasedInterruptTimePrecise` and `ProcessPrng`. |
| Release notes for 43.0.0, 44.0.0 and 45.0.0 | No Windows version change. |

The same checks give the same result for Electron 40.10.6, 43.8.7 and 45.2.3.
With no difference in Windows support, 45.2.3 was chosen as the newest stable
release, which has the longest security-fix window.

## What is not established

**This minimum has not been tested on a real old Windows build.** The evidence
above rules out the failures that can be read from the binaries. It cannot rule
out a runtime dependency that is loaded dynamically or a graphics driver
problem. The installer tests on unpatched Windows 10 and 11 virtual machines
(specification section 12.5) are what will confirm it. If one fails, raise
`XLOGO_MIN_WINDOWS_BUILD` in `apps/desktop/build/installer.nsh`, and update the
message's build number and this page.

Before upgrading Electron, repeat these checks and re-run the performance
budgets.
