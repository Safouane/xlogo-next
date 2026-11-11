@echo off
rem SPDX-License-Identifier: Apache-2.0
rem Installs the XLogo-Next benchmark agent for this user. Run once on the reference laptop.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Install-Agent.ps1"
pause
