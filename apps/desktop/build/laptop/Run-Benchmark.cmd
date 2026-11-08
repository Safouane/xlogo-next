@echo off
rem SPDX-License-Identifier: Apache-2.0
rem Runs the XLogo-Next benchmark on an installed copy. Run it from the desktop
rem session, not over remote desktop, and leave the computer alone until it ends.
setlocal

set "APP=%ProgramFiles%\XLogo-Next\XLogo-Next.exe"
if not exist "%APP%" set "APP=%LOCALAPPDATA%\Programs\XLogo-Next\XLogo-Next.exe"
if not exist "%APP%" (
  echo XLogo-Next is not installed. Run the XLogo-Next-Setup installer first.
  pause
  exit /b 2
)

echo Running the benchmark. This takes a minute or two.
echo Do not touch the computer, and keep the XLogo-Next window visible.
start "" /wait "%APP%" --benchmark
if errorlevel 1 (
  echo The benchmark failed. Look in the folder that opens for the report.
) else (
  echo Finished.
)
start "" "%USERPROFILE%\Documents\XLogo-Next-Benchmark"
pause
