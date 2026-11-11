# Reference laptop run

This is the check that decides the first milestone (specification section 14,
step 5). Run it on the Acer Extensa 215-51. Results from any other computer do
not count.

## Before you start

1. Share this folder from the PC over Wi-Fi and open it on the laptop. Copy its
   contents to the laptop's desktop.
2. Restart the laptop and log in at its own keyboard. Do not use remote desktop:
   a locked or remote session pauses frame timing, which makes the frame rate
   invalid.
3. Plug in the power, close other programs and wait a minute after logging in.

## Install

1. Run the `XLogo-Next-Setup-...-x64.exe` file in this folder. It replaces any
   earlier XLogo-Next. Windows SmartScreen will warn that the
   publisher is unknown, because the installer is not signed. Choose
   **More info**, then **Run anyway**.
2. Leave **For all users** selected, or choose **Only for me**.
3. Note whether the installer ran without a network connection, if you can test
   that.

## Benchmark

Startup varies a lot from one cold start to the next, so the startup budgets
are judged as the median of at least five runs. Each run must be a true cold
start: right after a restart, before opening XLogo-Next any other way.

1. Restart the laptop, log in and wait two minutes.
2. Double-click `Run-Benchmark.cmd`.
3. Do not touch the computer until it says **Finished** (a minute or two).
4. Repeat steps 1 to 3 until you have five runs.
5. A folder opens at `Documents\XLogo-Next-Benchmark`, holding a `.txt` summary
   and a `.json` report for each run. Bring them all back.

A run whose summary says `Warm start` does not count.

### Automatic series

`Run-Benchmark-Series.cmd` does the restarts for you. Double-click it, or run it
from a command prompt in this folder with options:

```
Run-Benchmark-Series.cmd -Runs 5 -WaitSeconds 120 -RestartSeconds 30
```

| Option | Meaning | Default |
|---|---|---|
| `-Runs` | Number of cold starts | 5 |
| `-WaitSeconds` | Wait after logging in, before the benchmark starts | 120 |
| `-RestartSeconds` | Countdown before each restart | 30 |
| `-Quick` | Short runs, to check that the series works; not valid for decisions | off |
| `-NoRestart` | Runs one after another without restarting; warm starts, for checking only | off |
| `-App` | Path to `XLogo-Next.exe`, if it is not installed in the usual place | installed copy |

It restarts the computer straight away. If the Windows account has no password,
Windows signs in by itself after each restart and the whole series runs
unattended; otherwise, log in after each restart. Leave the computer alone. A
window shows the run number and counts down, runs the benchmark, then restarts
again. When the last run is done, it shows a table of all runs and opens the
reports folder.

To cancel at any time, run `Run-Benchmark-Series.cmd -Stop`. It cancels a
pending restart and removes the login task. `Run-Benchmark-Series.cmd -Status`
shows how many runs are done.

The series uses a scheduled task named "XLogo-Next benchmark series" that runs
when you log in. It is removed when the series ends or is cancelled. The script
never changes passwords or sign-in settings.

A `3D ran on a software renderer` warning means the laptop's graphics driver is
blocked or too old, which is important to know.

## Also check

From the milestone: confirm that the shared folder works and that port 1948 can
be opened on the laptop, for the later network tests.

Open **Help > Diagnostics** in XLogo-Next and keep the saved report.

## Deciding

Compare the summary with the budgets it lists. If memory, startup or animation
cannot meet them on this laptop, the stack decision is reopened, starting with
C# and Avalonia.
