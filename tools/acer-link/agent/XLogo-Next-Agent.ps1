# SPDX-License-Identifier: Apache-2.0
<#
.SYNOPSIS
  The reference laptop's agent for XLogo-Next benchmarks. It runs at sign-in,
  asks the development PC for jobs every 30 seconds, and sends back its status
  and the benchmark reports. It only makes outgoing connections.

.DESCRIPTION
  Jobs it understands, and nothing else:
    quick         Optionally install a build, run one quick benchmark, send the report.
    series        Optionally install a build, run a benchmark series with restarts
                  (Run-Benchmark-Series.ps1), then send all its reports.
    port-test     Listen on a TCP port (1948) for a while and report whether the PC connected.
    net-test      Run XLogo-Next listening on port 1948, then sending to the PC (6.19).
    layout        Optionally install a build, run its layout check (section 7.1) in some
                  languages, and send the screenshots and reports.
    update-agent  Replace this script or the series script with newer copies, then restart.

  Installers are accepted only as XLogo-Next-Setup-<version>-x64.exe with the
  SHA-256 the job gives, and are installed for the current user only. A freshly
  installed build starts slowly for its first several launches while Windows
  scans and caches it, so quick and series jobs can first launch it a few times
  (warmups); those warm-up reports are logged and deleted, never sent as results.

.PARAMETER Once
  Polls once and exits, for testing.
#>
param([switch] $Once)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$AgentVersion = '4'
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

# Downloads a file the job names into the downloads folder and checks its SHA-256.
function Get-JobFile($File) {
  New-Item -ItemType Directory -Force -Path $Downloads | Out-Null
  $target = Join-Path $Downloads $File.name
  Invoke-WebRequest -Uri "$Server/api/files/$($File.name)" -Headers $Headers -OutFile $target -UseBasicParsing -TimeoutSec 600
  $hash = (Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($hash -ne ([string] $File.sha256).ToLowerInvariant()) { throw "Checksum mismatch for $($File.name)" }
  return $target
}

# Launches the build a few times with a quick benchmark so that the measured runs
# do not pay for Windows' first scans and the app's empty caches. The warm-up
# reports are deleted; their timings go to the log and the job's outcome.
function Invoke-WarmUp([int] $Count, [string] $JobId) {
  if ($Count -le 0) { return '' }
  $start = Get-Date
  for ($i = 1; $i -le $Count; $i++) {
    Send-Status "Warm-up launch $i of $Count" $JobId
    Start-Process -FilePath $AppPath -ArgumentList '--benchmark-quick' -Wait | Out-Null
  }
  $files = @(Get-ChildItem -LiteralPath $ReportFolder -Filter 'benchmark-*' -ErrorAction SilentlyContinue | Where-Object { $_.LastWriteTime -ge $start })
  $splash = @()
  foreach ($file in ($files | Where-Object { $_.Extension -eq '.json' } | Sort-Object Name)) {
    try { $splash += [math]::Round((Get-Content -LiteralPath $file.FullName -Raw | ConvertFrom-Json).startup.splashVisibleMs) } catch { $splash += '?' }
  }
  $files | Remove-Item -Force
  $summary = "warm-up splash ms: $($splash -join ', ')"
  Write-AgentLog "After $Count warm-up launch(es), $summary"
  return $summary
}

# Replaces the agent's own script or the series script, then starts the new agent.
function Update-Agent($Job) {
  if (Test-Path -LiteralPath $SeriesState) { throw 'A benchmark series is running; update the agent after it.' }
  $allowed = @('XLogo-Next-Agent.ps1', 'Run-Benchmark-Series.ps1')
  $ready = @()
  foreach ($file in $Job.files) {
    if ($allowed -notcontains [string] $file.name) { throw "Refused agent file $($file.name)" }
    $ready += @{ name = [string] $file.name; path = (Get-JobFile $file) }
  }
  foreach ($file in $ready) { Move-Item -LiteralPath $file.path -Destination (Join-Path $AgentHome $file.name) -Force }
  Complete-Job $Job $true "Agent files updated ($(($ready | ForEach-Object { $_.name }) -join ', ')); restarting"
  Start-Process -FilePath 'powershell.exe' -WindowStyle Minimized -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', (Join-Path $AgentHome 'XLogo-Next-Agent.ps1')
  exit 0
}

# The interface's layout check at the laptop's current Windows scaling: one run
# per language, each saving a report and screenshots, all sent back.
function Invoke-LayoutCheck($Job) {
  $folder = Join-Path $AgentHome "layout\$($Job.id)"
  New-Item -ItemType Directory -Force -Path $folder | Out-Null
  foreach ($language in @($Job.languages)) {
    if ([string] $language -notmatch '^[a-z]{2}(-[A-Z]{2})?$') { throw "Refused language $language" }
    Send-Status "Layout check in $language" $Job.id
    $process = Start-Process -FilePath $AppPath -ArgumentList "--layout-check=$folder", '-lang', $language -PassThru
    if (-not $process.WaitForExit(120000)) {
      Stop-Process -Id $process.Id -Force -ErrorAction SilentlyContinue
      throw "The layout check in $language did not finish in two minutes"
    }
  }
  $files = @(Get-ChildItem -LiteralPath $folder -File)
  foreach ($file in $files) { Send-File $Job $file.FullName }
  $problems = 0
  foreach ($report in ($files | Where-Object { $_.Name -like 'layout-*.json' })) {
    $problems += (Get-Content -LiteralPath $report.FullName -Raw | ConvertFrom-Json).problems
  }
  Remove-Item -LiteralPath $folder -Recurse -Force
  return "Layout check of $(Get-InstalledVersion) in $(@($Job.languages) -join ', '): $($files.Count) file(s), $problems problem(s)"
}

# The network test (6.19): XLogo-Next runs a program that listens three times on
# port 1948 and then sends to the PC. What it received and the PC's reply land
# in the home folder, where the program's files go; they are sent back.
function Invoke-NetTest($Job) {
  $program = Get-JobFile $Job.program
  $outputs = @('net-execute.txt', 'net-reply.txt') | ForEach-Object { Join-Path $env:USERPROFILE $_ }
  foreach ($output in $outputs) { Remove-Item -LiteralPath $output -Force -ErrorAction SilentlyContinue }
  Send-Status "Network test: XLogo-Next listening on TCP 1948 for up to $($Job.seconds) s" $Job.id
  $process = Start-Process -FilePath $AppPath -ArgumentList '-a', "`"$program`"" -PassThru
  $finished = $process.WaitForExit([int] $Job.seconds * 1000)
  if (-not $finished) { Stop-Process -Id $process.Id -Force -ErrorAction SilentlyContinue }
  $found = @()
  foreach ($output in $outputs) {
    if (Test-Path -LiteralPath $output) {
      Send-File $Job $output
      $found += "$(Split-Path -Leaf $output): $((Get-Content -LiteralPath $output -Raw).Trim())"
      Remove-Item -LiteralPath $output -Force
    }
  }
  $outcome = if ($found.Count -eq 2) { 'both directions worked' } else { 'incomplete' }
  $ending = if ($finished) { 'the program ended' } else { 'the program was stopped after the time limit' }
  Complete-Job $Job ($found.Count -eq 2) "Network test $outcome; $ending. $($found -join '; ')"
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
    'net-test' { Invoke-NetTest $Job; return }
    'layout' {
      Install-Build $Job.installer
      $warm = Invoke-WarmUp ([int] $Job.warmups) $Job.id
      $detail = Invoke-LayoutCheck $Job
      Complete-Job $Job $true $(if ($warm) { "$detail; $warm" } else { $detail })
      return
    }
    'update-agent' { Update-Agent $Job; return }
    'quick' {
      Install-Build $Job.installer
      $warm = Invoke-WarmUp ([int] $Job.warmups) $Job.id
      $since = Get-Date
      $flag = '--benchmark-quick'
      Start-Process -FilePath $AppPath -ArgumentList $flag -Wait | Out-Null
      $count = Send-Reports $Job $since
      $detail = "Quick benchmark of $(Get-InstalledVersion): $count report(s)"
      if ($warm) { $detail += "; $warm" }
      Complete-Job $Job ($count -gt 0) $detail
      return
    }
    'series' {
      if (Test-Path -LiteralPath $SeriesState) { throw 'A benchmark series is already running on the laptop.' }
      Install-Build $Job.installer
      $warm = Invoke-WarmUp ([int] $Job.warmups) $Job.id
      @{ job = $Job; startedAt = (Get-Date).ToString('o'); warmUp = $warm } | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $ActiveJobFile -Encoding UTF8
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
  $detail = "Series of $($active.job.runs) on $(Get-InstalledVersion): $count report(s)"
  if ($active.warmUp) { $detail += "; $($active.warmUp)" }
  Complete-Job $active.job ($count -ge [int] $active.job.runs) $detail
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
