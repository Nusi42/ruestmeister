<#
.SYNOPSIS
  Deploy the game-bridge plugin into the local Raid install and (re)launch.

.DESCRIPTION
  A C# plugin change only takes effect on a game restart — BepInEx loads plugins
  once at startup — and the DLL is locked while Raid runs. This conditionally
  stops the game, copies the freshly built ruestmeister_GameBridge.dll into
  BepInEx/plugins, cold-starts Plarium Play, and waits for the bridge to answer.

.PARAMETER Build
  Run `dotnet build gamebridge -c Release` first.

.PARAMETER NoLaunch
  Copy only — don't stop/relaunch the game (e.g. when it's already closed).

.EXAMPLE
  pwsh scripts/deploy-plugin.ps1 -Build
#>
[CmdletBinding()]
param(
  [switch]$Build,
  [switch]$NoLaunch
)

$ErrorActionPreference = "Stop"
. "$PSScriptRoot\bridge-port.ps1"
$repo    = Split-Path -Parent $PSScriptRoot
$dll     = Join-Path $repo "gamebridge\bin\Release\net6.0\ruestmeister_GameBridge.dll"
$plugins = Join-Path $env:LOCALAPPDATA "PlariumPlay\StandAloneApps\raid-shadow-legends\build\BepInEx\plugins"
$dest    = Join-Path $plugins "ruestmeister_GameBridge.dll"
$statusUrl = "http://localhost:$(Resolve-BridgePort)/status"

if ($Build) {
  Write-Host "building plugin..." -ForegroundColor Cyan
  $dotnet = if (Get-Command dotnet -ErrorAction SilentlyContinue) { "dotnet" }
            else { "C:\Program Files\dotnet\dotnet.exe" }
  & $dotnet build (Join-Path $repo "gamebridge") -c Release | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "plugin build failed" }
}

if (-not (Test-Path $dll)) { throw "plugin DLL not found ($dll) — build it first (-Build)" }
if (-not (Test-Path $plugins)) { throw "plugins folder not found ($plugins) — set up the bridge first" }

# The DLL is locked while Raid runs — stop the game (and launcher chain) first.
$running = Get-Process -Name Raid, PlariumPlay, PlariumPlay.NetHost -ErrorAction SilentlyContinue
if ($running) {
  Write-Host "stopping game: $($running.Name -join ', ')" -ForegroundColor Cyan
  $running | Stop-Process -Force -ErrorAction SilentlyContinue
  Start-Sleep -Seconds 5
}

Copy-Item $dll $dest -Force
$info = Get-Item $dest
Write-Host ("deployed {0:N0} bytes @ {1}" -f $info.Length, $info.LastWriteTime) -ForegroundColor Green

if ($NoLaunch) { Write-Host "not launching (-NoLaunch)."; return }

# Cold start: strip ELECTRON_RUN_AS_NODE (VS Code's extension host sets it and it
# breaks Plarium Play's preloader), then launch with -gameid so the webapp
# auto-starts the game instead of just navigating to it.
Remove-Item Env:\ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
Start-Process (Join-Path $env:LOCALAPPDATA "PlariumPlay\PlariumPlay.exe") `
  -ArgumentList "-gameid=101", "-tray-start"
Write-Host "launched — waiting for the bridge..." -ForegroundColor Cyan

$deadline = (Get-Date).AddSeconds(90)
while ((Get-Date) -lt $deadline) {
  try {
    $r = Invoke-RestMethod -Uri $statusUrl -Headers (Get-BridgeHeaders) -TimeoutSec 5 -ErrorAction Stop
    Write-Host ("bridge up: scene={0} logged_in={1}" -f $r.scene, $r.logged_in) -ForegroundColor Green
    return
  } catch { Start-Sleep -Seconds 3 }
}
Write-Warning "bridge did not answer within 90s — check the game window"
