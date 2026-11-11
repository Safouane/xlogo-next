<!-- SPDX-License-Identifier: Apache-2.0 -->
# XLogo-Next benchmark agent for the reference laptop

The agent lets the development PC run benchmarks on this laptop over the home network, without copying files by hand. It starts when you sign in. Every 30 seconds it asks the PC for a job. It sends back its status and the benchmark reports.

The laptop only makes outgoing connections to the PC. It opens no port, except during a port 1948 test, and changes no Windows settings.

## Install, once

1. Copy this whole folder to the laptop, for example to the Desktop.
2. Double-click `Install-Agent.cmd`.
3. It should end with **The development PC answered. The laptop is linked.**

If it says XLogo-Next is installed for all users, uninstall that copy once: Settings > Apps > Installed apps > XLogo-Next > Uninstall. New builds then install for your account without prompts.

## What it does

- **Install a build:** only files named `XLogo-Next-Setup-<version>-x64.exe` whose checksum matches the job. They install for the current user, silently. A new build is then launched a few times before anything is measured, because Windows makes a fresh install start slowly at first.
- **Update itself:** the PC can send newer copies of `XLogo-Next-Agent.ps1` and `Run-Benchmark-Series.ps1`, checked the same way. The agent replaces them and restarts. You never need to copy the folder again.
- **Quick benchmark:** one short run, with no restart.
- **Benchmark series:** runs `Run-Benchmark-Series.ps1`, which restarts the laptop between runs. Leave it alone until it is done.
- **Port test:** listens on TCP port 1948 for a while and reports whether the PC reached it. Windows may ask whether to allow PowerShell through the firewall; that answer is yours.

`agent-config.json` holds the PC's address and a secret key. Keep it on this laptop only.

## Remove

Double-click `Uninstall-Agent.cmd`.
