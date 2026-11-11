@echo off
rem SPDX-License-Identifier: Apache-2.0
rem Removes the XLogo-Next benchmark agent from this laptop.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Uninstall-Agent.ps1"
pause
