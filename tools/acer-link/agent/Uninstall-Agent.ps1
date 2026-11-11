# SPDX-License-Identifier: Apache-2.0
# Removes the XLogo-Next benchmark agent: its sign-in task, its running copy and its folder.
$taskName = 'XLogo-Next agent'
if (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue) {
  Stop-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
  Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
}
Get-CimInstance Win32_Process -Filter "Name = 'powershell.exe'" |
  Where-Object { $_.CommandLine -like '*XLogo-Next-Agent.ps1*' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
$folder = Join-Path $env:LOCALAPPDATA 'XLogo-Next-Agent'
if (Test-Path -LiteralPath $folder) { Remove-Item -LiteralPath $folder -Recurse -Force }
Write-Host 'The XLogo-Next agent is removed.'
