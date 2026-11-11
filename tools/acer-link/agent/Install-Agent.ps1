# SPDX-License-Identifier: Apache-2.0
<#
.SYNOPSIS
  Installs the XLogo-Next benchmark agent for the current user on the
  reference laptop. Run once, from the folder that holds agent-config.json.

  It copies the agent into %LOCALAPPDATA%\XLogo-Next-Agent, registers a task
  that starts it at every sign-in at normal priority, starts it now, and checks
  that the development PC answers. It needs no administrator rights and
  changes no Windows settings.
#>
$ErrorActionPreference = 'Stop'
$source = Split-Path -Parent $PSCommandPath
$target = Join-Path $env:LOCALAPPDATA 'XLogo-Next-Agent'
$taskName = 'XLogo-Next agent'

foreach ($name in @('XLogo-Next-Agent.ps1', 'Run-Benchmark-Series.ps1', 'agent-config.json')) {
  if (-not (Test-Path -LiteralPath (Join-Path $source $name))) { throw "Missing $name next to this script." }
}

# Stop a running agent before replacing its files.
if (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue) {
  Stop-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
  Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
}
Get-CimInstance Win32_Process -Filter "Name = 'powershell.exe'" |
  Where-Object { $_.CommandLine -like '*XLogo-Next-Agent.ps1*' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

New-Item -ItemType Directory -Force -Path $target | Out-Null
foreach ($name in @('XLogo-Next-Agent.ps1', 'Run-Benchmark-Series.ps1', 'agent-config.json')) {
  Copy-Item -LiteralPath (Join-Path $source $name) -Destination (Join-Path $target $name) -Force
}

$agent = Join-Path $target 'XLogo-Next-Agent.ps1'
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Minimized -File `"$agent`""
$trigger = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
# Normal priority (4): Task Scheduler's default would also lower XLogo-Next, which the agent starts.
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew -Priority 4
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
Start-ScheduledTask -TaskName $taskName

$config = Get-Content -LiteralPath (Join-Path $target 'agent-config.json') -Raw | ConvertFrom-Json
Write-Host "Agent installed in $target and started."
Write-Host "Checking that the development PC answers at $($config.server) ..."
try {
  $body = @{ message = 'Agent installer connected'; computer = $env:COMPUTERNAME } | ConvertTo-Json
  Invoke-RestMethod -Method Post -Uri "$($config.server.TrimEnd('/'))/api/status" -Headers @{ 'X-Link-Key' = $config.key } -Body $body -ContentType 'application/json' -TimeoutSec 15 | Out-Null
  Write-Host 'The development PC answered. The laptop is linked.' -ForegroundColor Green
} catch {
  Write-Host "The development PC did not answer: $($_.Exception.Message)" -ForegroundColor Yellow
  Write-Host 'Check that both machines are on the same network, and that the link service is running on the PC and allowed by its firewall.'
}

$allUsers = Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*' -ErrorAction SilentlyContinue |
  Where-Object { $_.DisplayName -like 'XLogo-Next*' }
if ($allUsers) {
  Write-Host ''
  Write-Host 'XLogo-Next is installed for all users on this laptop. Builds from the PC install for the current' -ForegroundColor Yellow
  Write-Host 'user without prompts, which needs the all-users copy removed once:' -ForegroundColor Yellow
  Write-Host '  Settings > Apps > Installed apps > XLogo-Next > Uninstall' -ForegroundColor Yellow
}
