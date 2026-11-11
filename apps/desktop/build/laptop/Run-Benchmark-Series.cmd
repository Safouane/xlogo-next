@echo off
rem SPDX-License-Identifier: Apache-2.0
rem Runs the XLogo-Next benchmark several times, each after a restart. Options, for example:
rem   Run-Benchmark-Series.cmd -Runs 5 -WaitSeconds 120
rem   Run-Benchmark-Series.cmd -Stop      (cancel a series)
rem   Run-Benchmark-Series.cmd -Status    (how far a series has got)
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Run-Benchmark-Series.ps1" %*
if errorlevel 1 pause
