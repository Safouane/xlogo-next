# SPDX-License-Identifier: Apache-2.0
# Exercises the Windows installer on a disposable CI machine.
$ErrorActionPreference = 'Stop'

$setup = (Get-ChildItem 'apps/desktop/release/XLogo-Next-Setup-*.exe' | Select-Object -First 1).FullName
$installed = Join-Path $env:LOCALAPPDATA 'Programs\XLogo-Next'
$exe = Join-Path $installed 'XLogo-Next.exe'

function Invoke-Program($path, $arguments) {
  (Start-Process -FilePath $path -ArgumentList $arguments -Wait -PassThru).ExitCode
}

Write-Host 'A Windows build that is too old is refused.'
foreach ($build in 7601, 9600, 10239) {
  $code = Invoke-Program $setup @('/S', "/SimulateWindowsBuild=$build")
  if ($code -ne 3) { throw "Build ${build}: expected exit code 3, got $code" }
  if (Test-Path $exe) { throw "Build ${build}: the application was installed" }
}

Write-Host 'The minimum build is accepted, and the application installs per user.'
$code = Invoke-Program $setup @('/S', '/currentuser', '/SimulateWindowsBuild=10240')
if ($code -ne 0) { throw "Install: exit code $code" }
if (-not (Test-Path $exe)) { throw 'Install: the application is missing' }

Write-Host 'Unused Chromium locales are removed.'
# electron-builder keeps es-419 along with es.
$locales = (Get-ChildItem (Join-Path $installed 'locales') -Filter '*.pak').BaseName | Sort-Object
$expected = 'ar', 'ca', 'de', 'el', 'en-US', 'es', 'es-419', 'fr', 'hu', 'it', 'pt-BR'
if (($locales -join ' ') -ne ($expected -join ' ')) { throw "Unexpected locale files: $locales" }

foreach ($file in 'LICENSE.txt', 'NOTICE.txt', 'THIRD-PARTY-NOTICES.txt') {
  if (-not (Test-Path (Join-Path $installed $file))) { throw "$file was not installed" }
}

Write-Host 'The installed application reports diagnostics.'
$diagnostics = Join-Path $env:RUNNER_TEMP 'diagnostics.json'
$code = Invoke-Program $exe @("--diagnostics-out=$diagnostics")
if ($code -ne 0) { throw "Diagnostics: exit code $code" }
$report = Get-Content $diagnostics -Raw | ConvertFrom-Json
if ($report.windows.build -lt 10240) { throw 'Diagnostics: no Windows build' }

Write-Host 'The installed application completes a quick benchmark.'
$benchmark = Join-Path $env:RUNNER_TEMP 'benchmark.json'
$code = Invoke-Program $exe @('--benchmark-quick', "--benchmark-out=$benchmark")
Get-Content ($benchmark -replace '\.json$', '.txt')
if ($code -ne 0) { throw "Benchmark: exit code $code" }
$result = Get-Content $benchmark -Raw | ConvertFrom-Json
if ($result.failed) { throw "Benchmark failed: $($result.error)" }
if (-not $result.scenarios.environment.crossOriginIsolated) { throw 'Benchmark: not cross-origin isolated' }
if ($result.scenarios.animation100k.runs[0].statements -ne 200004) { throw 'Benchmark: the workload did not run' }

Write-Host 'The application uninstalls.'
$code = Invoke-Program (Join-Path $installed 'Uninstall XLogo-Next.exe') @('/S', '/currentuser')
if ($code -ne 0) { throw "Uninstall: exit code $code" }
for ($i = 0; $i -lt 30 -and (Test-Path $exe); $i++) { Start-Sleep -Seconds 1 }
if (Test-Path $exe) { throw 'Uninstall: the application is still there' }

Write-Host 'Installer checks passed.'
