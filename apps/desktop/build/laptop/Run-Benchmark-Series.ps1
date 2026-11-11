# SPDX-License-Identifier: Apache-2.0
<#
.SYNOPSIS
  Runs the XLogo-Next benchmark several times, each right after a restart,
  so that every run is a true cold start (specification section 12.4).

.DESCRIPTION
  Start a series with Run-Benchmark-Series.cmd, or:

    powershell -ExecutionPolicy Bypass -File Run-Benchmark-Series.ps1 -Runs 5 -WaitSeconds 120

  The script saves its settings, registers a scheduled task that starts it again
  each time you log in, and restarts the computer. After each login it waits,
  runs the benchmark, and restarts again, until all runs are done. Then it
  removes the task and shows a summary. If the account has no password, Windows
  signs in by itself and the whole series runs unattended; otherwise, log in after
  each restart. The script never touches passwords or sign-in settings.

  To cancel a series at any time:   Run-Benchmark-Series.cmd -Stop
  To see how far a series has got:  Run-Benchmark-Series.cmd -Status

.PARAMETER Runs
  How many cold starts to measure. Default 5, the minimum for the startup budgets.

.PARAMETER WaitSeconds
  How long to wait after logging in before starting XLogo-Next, so that Windows
  finishes its own startup work. Default 120.

.PARAMETER RestartSeconds
  The countdown before each restart, during which the series can be cancelled. Default 30.

.PARAMETER Quick
  Short benchmark runs, for checking that the series works. Not valid for decisions.

.PARAMETER NoRestart
  Runs one after another without restarting. Warm starts, for checking only.

.PARAMETER App
  The path to XLogo-Next.exe. By default the installed copy is found.

.PARAMETER Unattended
  At the end, does not open the reports folder or wait for Enter. The laptop's
  benchmark agent uses this.
#>
[CmdletBinding(DefaultParameterSetName = 'Start')]
param(
  [Parameter(ParameterSetName = 'Start')][ValidateRange(1, 50)][int] $Runs = 5,
  [Parameter(ParameterSetName = 'Start')][ValidateRange(0, 3600)][int] $WaitSeconds = 120,
  [Parameter(ParameterSetName = 'Start')][ValidateRange(5, 600)][int] $RestartSeconds = 30,
  [Parameter(ParameterSetName = 'Start')][switch] $Quick,
  [Parameter(ParameterSetName = 'Start')][switch] $NoRestart,
  [Parameter(ParameterSetName = 'Start')][string] $App,
  [Parameter(ParameterSetName = 'Start')][switch] $Unattended,
  [Parameter(ParameterSetName = 'Continue', Mandatory = $true)][switch] $Continue,
  [Parameter(ParameterSetName = 'Stop', Mandatory = $true)][switch] $Stop,
  [Parameter(ParameterSetName = 'Status', Mandatory = $true)][switch] $Status
)

$ErrorActionPreference = 'Stop'
$TaskName = 'XLogo-Next benchmark series'
$StateFolder = Join-Path $env:LOCALAPPDATA 'XLogo-Next-Benchmark-Series'
$StateFile = Join-Path $StateFolder 'state.json'
$ScriptCopy = Join-Path $StateFolder 'Run-Benchmark-Series.ps1'
$ReportFolder = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'XLogo-Next-Benchmark'

function Find-App([string] $Given) {
  if ($Given) {
    if (Test-Path -LiteralPath $Given) { return (Resolve-Path -LiteralPath $Given).Path }
    throw "XLogo-Next.exe not found at $Given"
  }
  foreach ($candidate in @(
      (Join-Path $env:ProgramFiles 'XLogo-Next\XLogo-Next.exe'),
      (Join-Path $env:LOCALAPPDATA 'Programs\XLogo-Next\XLogo-Next.exe'))) {
    if (Test-Path -LiteralPath $candidate) { return $candidate }
  }
  throw 'XLogo-Next is not installed. Run the XLogo-Next-Setup installer first.'
}

function Read-State {
  if (-not (Test-Path -LiteralPath $StateFile)) { return $null }
  return Get-Content -LiteralPath $StateFile -Raw -Encoding UTF8 | ConvertFrom-Json
}

function Save-State($State) {
  New-Item -ItemType Directory -Force -Path $StateFolder | Out-Null
  $State | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $StateFile -Encoding UTF8
}

function Register-SeriesTask {
  $arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$ScriptCopy`" -Continue"
  $action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $arguments
  $trigger = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
  $principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
  # Priority 4 is normal. Task Scheduler's default, 7, is below normal, and XLogo-Next would
  # inherit lower CPU, I/O and memory priority, which made startups ten times slower.
  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 2) -Priority 4
  Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
}

function Unregister-SeriesTask {
  if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) {
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
  }
}

function Request-Restart([int] $Seconds, [string] $Why) {
  Write-Host ''
  Write-Host "Restarting in $Seconds seconds ($Why)." -ForegroundColor Yellow
  Write-Host 'To cancel the series instead, run:  Run-Benchmark-Series.cmd -Stop' -ForegroundColor Yellow
  # Through cmd.exe, so that shutdown.exe's messages are not errors in Windows PowerShell 5.1.
  & cmd.exe /c "shutdown.exe /r /t $Seconds /c `"XLogo-Next benchmark series: $Why`" >nul 2>&1"
  if ($LASTEXITCODE -ne 0) { throw "Windows refused the restart (shutdown.exe code $LASTEXITCODE). Restart by hand; the series continues after login." }
}

function Wait-WithCountdown([int] $Seconds, [string] $Label) {
  for ($left = $Seconds; $left -gt 0; $left--) {
    Write-Progress -Activity $Label -Status "$left seconds left" -PercentComplete (100 * ($Seconds - $left) / [math]::Max(1, $Seconds))
    Start-Sleep -Seconds 1
  }
  Write-Progress -Activity $Label -Completed
}

# Runs XLogo-Next once with --benchmark and returns the path of the report it wrote, or $null.
function Invoke-Benchmark([string] $AppPath, [bool] $QuickRun) {
  $before = Get-Date
  $flag = '--benchmark'
  if ($QuickRun) { $flag = '--benchmark-quick' }
  Write-Host 'Running the benchmark. This takes a minute or two. Do not touch the computer.'
  $process = Start-Process -FilePath $AppPath -ArgumentList $flag -PassThru -Wait
  $report = Get-ChildItem -LiteralPath $ReportFolder -Filter 'benchmark-*.json' -ErrorAction SilentlyContinue |
    Where-Object { $_.LastWriteTime -ge $before } | Sort-Object LastWriteTime | Select-Object -Last 1
  if ($process.ExitCode -ne 0) { Write-Host "XLogo-Next ended with code $($process.ExitCode)." -ForegroundColor Red }
  if ($report) { return $report.FullName }
  return $null
}

function Get-Median([double[]] $Values) {
  if ($Values.Count -eq 0) { return [double]::NaN }
  $sorted = $Values | Sort-Object
  return $sorted[[math]::Floor(($sorted.Count - 1) / 2)]
}

function Show-Summary($Reports) {
  $rows = @()
  foreach ($path in $Reports) {
    if (-not $path -or -not (Test-Path -LiteralPath $path)) { continue }
    $report = Get-Content -LiteralPath $path -Raw -Encoding UTF8 | ConvertFrom-Json
    if (-not $report.budgets) {
      $rows += [pscustomobject]@{ Run = (Split-Path $path -Leaf); Result = 'FAILED' }
      continue
    }
    $memory = $report.scenarios.memory2d
    $over = @($report.budgets | Where-Object { -not $_.withinBudget } | ForEach-Object { $_.id })
    $rows += [pscustomobject]@{
      Run        = (Split-Path $path -Leaf).Substring(10, 19)
      ColdStart  = $report.startup.coldStartLikely
      SplashMs   = [math]::Round($report.startup.splashVisibleMs)
      UsableMs   = [math]::Round($report.startup.usableMs)
      Mem2dMb    = [math]::Round($memory.peakWorkingSetMb)
      Private2dMb = [math]::Round($memory.peakPrivateMb)
      StopWorstMs = [math]::Round($report.scenarios.stopLatency.maxMs, 1)
      Over       = ($over -join ', ')
    }
  }
  Write-Host ''
  Write-Host 'XLogo-Next benchmark series' -ForegroundColor Cyan
  $rows | Format-Table -AutoSize | Out-String | Write-Host
  $valid = @($rows | Where-Object { $_.UsableMs })
  if ($valid.Count -gt 0) {
    Write-Host ("Median splash {0} ms, median usable {1} ms, 2D memory {2} to {3} MB, budget 400." -f `
      (Get-Median ($valid | ForEach-Object { $_.SplashMs })), (Get-Median ($valid | ForEach-Object { $_.UsableMs })),
      ($valid | Measure-Object Mem2dMb -Minimum).Minimum, ($valid | Measure-Object Mem2dMb -Maximum).Maximum)
  }
  Write-Host "Reports: $ReportFolder"
}

switch ($PSCmdlet.ParameterSetName) {
  'Status' {
    $state = Read-State
    if (-not $state) { Write-Host 'No benchmark series is running.'; break }
    Write-Host ("Series started {0}: {1} of {2} runs done, waiting {3} s after login." -f $state.startedAt, $state.done, $state.runs, $state.waitSeconds)
    break
  }

  'Stop' {
    # Cancels a pending restart, if there is one.
    & cmd.exe /c 'shutdown.exe /a >nul 2>&1'
    Unregister-SeriesTask
    $state = Read-State
    if (Test-Path -LiteralPath $StateFolder) { Remove-Item -LiteralPath $StateFolder -Recurse -Force }
    Write-Host 'The benchmark series is cancelled: no restart is pending and the login task is removed.'
    if ($state -and $state.reports) { Show-Summary $state.reports }
    break
  }

  'Start' {
    if (Read-State) { throw 'A benchmark series is already running. Cancel it first with -Stop.' }
    $appPath = Find-App $App
    $state = [pscustomobject]@{
      runs = $Runs; done = 0; waitSeconds = $WaitSeconds; restartSeconds = $RestartSeconds
      quick = [bool] $Quick; app = $appPath; startedAt = (Get-Date).ToString('s'); reports = @()
      unattended = [bool] $Unattended
    }

    if ($NoRestart) {
      Write-Host "Warm series of $Runs runs, without restarting. For checking only." -ForegroundColor Yellow
      for ($run = 1; $run -le $Runs; $run++) {
        Write-Host "Run $run of $Runs"
        Wait-WithCountdown $WaitSeconds "Run $run of ${Runs}: waiting before the benchmark"
        $state.reports += (Invoke-Benchmark $appPath ([bool] $Quick))
      }
      Show-Summary $state.reports
      break
    }

    Save-State $state
    Copy-Item -LiteralPath $PSCommandPath -Destination $ScriptCopy -Force
    Register-SeriesTask
    Write-Host "Benchmark series of $Runs cold starts, waiting $WaitSeconds s after each login."
    Write-Host 'Leave the computer alone. After each restart the series continues once Windows has signed in'
    Write-Host '(by itself if the account has no password; otherwise log in).'
    Request-Restart $RestartSeconds 'first cold start'
    break
  }

  'Continue' {
    $state = Read-State
    if (-not $state) { Unregister-SeriesTask; break }
    $run = [int] $state.done + 1
    $host.UI.RawUI.WindowTitle = "XLogo-Next benchmark series: run $run of $($state.runs)"
    Write-Host "XLogo-Next benchmark series: run $run of $($state.runs)" -ForegroundColor Cyan
    Write-Host 'Leave the computer alone. To cancel, close this window and run Run-Benchmark-Series.cmd -Stop.'
    Wait-WithCountdown ([int] $state.waitSeconds) "Run $run of $($state.runs): waiting for Windows to settle"
    $report = Invoke-Benchmark $state.app ([bool] $state.quick)
    $state.reports = @($state.reports) + @($report)
    $state.done = $run
    Save-State $state
    if ($run -lt [int] $state.runs) {
      Request-Restart ([int] $state.restartSeconds) "cold start $($run + 1) of $($state.runs)"
    } else {
      Unregister-SeriesTask
      Remove-Item -LiteralPath $StateFolder -Recurse -Force
      Show-Summary $state.reports
      if (-not $state.unattended) {
        Start-Process -FilePath $ReportFolder
        Read-Host 'Finished. Press Enter to close'
      }
    }
    break
  }
}
