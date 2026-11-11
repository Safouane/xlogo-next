# SPDX-License-Identifier: Apache-2.0
<#
.SYNOPSIS
  The reference laptop's agent for XLogo-Next benchmarks. It runs at sign-in,
  asks the development PC for jobs every 30 seconds, and sends back its status
  and the benchmark reports. It only makes outgoing connections.

.DESCRIPTION
  Jobs it understands, and nothing else:
    quick      Optionally install a build, run one quick benchmark, send the report.
    series     Optionally install a build, run a benchmark series with restarts
               (Run-Benchmark-Series.ps1), then send all its reports.
    port-test  Listen on a TCP port (1948) for a while and report whether the PC connected.

  Installers are accepted only as XLogo-Next-Setup-<version>-x64.exe with the
  SHA-256 the job gives, and are installed for the current user only.

.PARAMETER Once
  Polls once and exits, for testing.
#>
param([switch] $Once)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$AgentVersion = '1'
$AgentHome = Split-Path -Parent $PSCommandPath
$Config = Get-Content -LiteralPath (Join-Path $AgentHome 'agent-config.json') -Raw | ConvertFrom-Json
$Headers = @{ 'X-Link-Key' = [string] $Config.key }
$Server = ([string] $Config.server).TrimEnd('/')
$ActiveJobFile = Join-Path $AgentHome 'active-job.json'
$Downloads = Join-Path $AgentHome 'downloads'
$LogFile = Join-Path $AgentHome 'agent.log'
$SeriesScript = Join-Path $AgentHome 'Run-Benchmark-Series.ps1'
$SeriesState = Join-Path $env:LOCALAPPDATA 'XLogo-Next-Benchmark-Series\state.json'
$ReportFolder = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'XLogo-Next-Benchmark'
$AppPath = Join-Path $env:LOCALAPPDATA 'Programs\XLogo-Next\XLogo-Next.exe'
if ($Config.app) { $AppPath = [string] $Config.app }

function Write-AgentLog([string] $Text) {
  $line = '{0}  {1}' -f (Get-Date).ToString('s'), $Text
  Add-Content -LiteralPath $LogFile -Value $line -Encoding UTF8
  Write-Host $line
}

function Get-InstalledVersion {
  if (Test-Path -LiteralPath $AppPath) { return (Get-Item -LiteralPath $AppPath).VersionInfo.ProductVersion }
  return $null
}

function Send-Status([string] $Message, [string] $JobId) {
  $series = $null
  if (Test-Path -LiteralPath $SeriesState) {
    $state = Get-Content -LiteralPath $SeriesState -Raw | ConvertFrom-Json
    $series = @{ done = $state.done; runs = $state.runs; startedAt = $state.startedAt }
  }
  $os = Get-CimInstance Win32_OperatingSystem
  $body = @{
    agentVersion = $AgentVersion
    computer = $env:COMPUTERNAME
    uptimeSeconds = [math]::Round(((Get-Date) - $os.LastBootUpTime).TotalSeconds)
    freeMemoryMb = [math]::Round($os.FreePhysicalMemory / 1024)
    installedVersion = Get-InstalledVersion
    series = $series
    message = $Message
    jobId = $JobId
  } | ConvertTo-Json -Depth 4
  try {
    Invoke-RestMethod -Method Post -Uri "$Server/api/status" -Headers $Headers -Body $body -ContentType 'application/json' -TimeoutSec 20 | Out-Null
  } catch {
    Write-AgentLog "Could not reach $Server ($($_.Exception.Message))"
  }
}

function Complete-Job($Job, [bool] $Ok, [string] $Detail) {
  $body = @{ ok = $Ok; detail = $Detail } | ConvertTo-Json
  Invoke-RestMethod -Method Post -Uri "$Server/api/done/$($Job.id)" -Headers $Headers -Body $body -ContentType 'application/json' -TimeoutSec 30 | Out-Null
  Write-AgentLog "Job $($Job.id) finished: $Detail"
  Send-Status "Job finished: $Detail" $Job.id
}

function Send-File($Job, [string] $Path) {
  $name = Split-Path -Leaf $Path
  Invoke-RestMethod -Method Put -Uri "$Server/api/results/$($Job.id)/$name" -Headers $Headers -InFile $Path -ContentType 'application/octet-stream' -TimeoutSec 120 | Out-Null
}

# Sends every report written since the given time. Returns how many benchmark runs were sent.
function Send-Reports($Job, [datetime] $Since) {
  $files = @(Get-ChildItem -LiteralPath $ReportFolder -Filter 'benchmark-*' -ErrorAction SilentlyContinue | Where-Object { $_.LastWriteTime -ge $Since })
  foreach ($file in $files) { Send-File $Job $file.FullName }
  Send-File $Job $LogFile
  return @($files | Where-Object { $_.Extension -eq '.json' }).Count
}

function Install-Build($Installer) {
  if (-not $Installer) { return }
  if ($Installer.name -notmatch '^XLogo-Next-Setup-[0-9.]+-x64\.exe$') { throw "Refused installer name $($Installer.name)" }
  $allUsers = Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*' -ErrorAction SilentlyContinue |
    Where-Object { $_.DisplayName -like 'XLogo-Next*' }
  if ($allUsers) { throw 'An all-users XLogo-Next is installed. Uninstall it once from Settings > Apps, so that builds can install without prompts.' }
  New-Item -ItemType Directory -Force -Path $Downloads | Out-Null
  $target = Join-Path $Downloads $Installer.name
  Write-AgentLog "Downloading $($Installer.name)"
  Invoke-WebRequest -Uri "$Server/api/files/$($Installer.name)" -Headers $Headers -OutFile $target -UseBasicParsing -TimeoutSec 600
  $hash = (Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($hash -ne ([string] $Installer.sha256).ToLowerInvariant()) { throw "Installer checksum mismatch for $($Installer.name)" }
  Write-AgentLog "Installing $($Installer.name) for the current user"
  $process = Start-Process -FilePath $target -ArgumentList '/S', '/currentuser' -PassThru -Wait
  if ($process.ExitCode -ne 0) { throw "Installer exited with code $($process.ExitCode)" }
  $installed = Get-InstalledVersion
  if (-not $installed -or -not $installed.StartsWith([string] $Installer.version)) { throw "Installed version is $installed, expected $($Installer.version)" }
  Remove-Item -LiteralPath $target -Force
}

function Invoke-PortTest($Job) {
  $port = [int] $Job.port
  $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Any, $port)
  $listener.Start()
  Send-Status "Listening on TCP $port for $($Job.seconds) s" $Job.id
  try {
    $accept = $listener.AcceptTcpClientAsync()
    if ($accept.Wait([int] $Job.seconds * 1000)) {
      $client = $accept.Result
      $from = $client.Client.RemoteEndPoint.ToString()
      $client.Close()
      Complete-Job $Job $true "A connection reached TCP $port from $from"
    } else {
      Complete-Job $Job $false "No connection reached TCP $port in $($Job.seconds) s"
    }
  } finally {
    $listener.Stop()
  }
}

function Invoke-LinkJob($Job) {
  Write-AgentLog "Starting job $($Job.id) ($($Job.type))"
  Send-Status "Starting $($Job.type)" $Job.id
  switch ($Job.type) {
    'port-test' { Invoke-PortTest $Job; return }
    'quick' {
      Install-Build $Job.installer
      $since = Get-Date
      $flag = '--benchmark-quick'
      Start-Process -FilePath $AppPath -ArgumentList $flag -Wait | Out-Null
      $count = Send-Reports $Job $since
      Complete-Job $Job ($count -gt 0) "Quick benchmark of $(Get-InstalledVersion): $count report(s)"
      return
    }
    'series' {
      Install-Build $Job.installer
      if (Test-Path -LiteralPath $SeriesState) { throw 'A benchmark series is already running on the laptop.' }
      @{ job = $Job; startedAt = (Get-Date).ToString('o') } | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $ActiveJobFile -Encoding UTF8
      $arguments = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $SeriesScript, '-Runs', [string] $Job.runs, '-WaitSeconds', [string] $Job.waitSeconds, '-App', $AppPath, '-Unattended')
      if ($Job.quick) { $arguments += '-Quick' }
      if ($Job.noRestart) { $arguments += '-NoRestart' }
      $process = Start-Process -FilePath 'powershell.exe' -ArgumentList $arguments -PassThru -Wait
      if ($process.ExitCode -ne 0) {
        Remove-Item -LiteralPath $ActiveJobFile -Force
        throw "The series script exited with code $($process.ExitCode)"
      }
      Send-Status "Series of $($Job.runs) started; the laptop restarts between runs" $Job.id
      return
    }
    default { throw "Unknown job type $($Job.type)" }
  }
}

# A series runs across restarts; once its state file is gone, send its reports.
function Resume-ActiveJob {
  if (-not (Test-Path -LiteralPath $ActiveJobFile)) { return $false }
  $active = Get-Content -LiteralPath $ActiveJobFile -Raw | ConvertFrom-Json
  if (Test-Path -LiteralPath $SeriesState) {
    Send-Status 'Series in progress' $active.job.id
    return $true
  }
  $count = Send-Reports $active.job ([datetime]::Parse($active.startedAt))
  Remove-Item -LiteralPath $ActiveJobFile -Force
  Complete-Job $active.job ($count -ge [int] $active.job.runs) "Series of $($active.job.runs) on $(Get-InstalledVersion): $count report(s)"
  return $true
}

Write-AgentLog "Agent $AgentVersion started; server $Server"
Send-Status 'Agent started' $null
while ($true) {
  try {
    if (-not (Resume-ActiveJob)) {
      $job = Invoke-RestMethod -Method Get -Uri "$Server/api/job" -Headers $Headers -TimeoutSec 20
      if ($job -and $job.id) {
        try {
          Invoke-LinkJob $job
        } catch {
          Write-AgentLog "Job $($job.id) failed: $($_.Exception.Message)"
          try { Complete-Job $job $false $_.Exception.Message } catch { Write-AgentLog "Could not report the failure: $($_.Exception.Message)" }
        }
      } else {
        Send-Status 'Idle' $null
      }
    }
  } catch {
    Write-AgentLog "Poll failed: $($_.Exception.Message)"
  }
  if ($Once) { break }
  Start-Sleep -Seconds 30
}
