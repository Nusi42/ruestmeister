<#
.SYNOPSIS
    Removes every ruestmeister / BepInEx file from the game folder, restoring Raid to
    stock. The inject launch mode needs NOTHING in the game folder, so this is
    safe to run any time; only the dev-only doorstop mode puts files there.

.DESCRIPTION
    Deletes the doorstop proxy (winhttp.dll), doorstop_config.ini, and the whole
    BepInEx/ + dotnet/ tree from the game's build folder. Stops the game first so
    nothing is locked. Our own runtime bundle (%LOCALAPPDATA%\ruestmeister\
    bridge-runtime) is left untouched - that's where the inject mode hosts from.

.EXAMPLE
    npm run game:clean
#>
[CmdletBinding()]
param()
$ErrorActionPreference = "Stop"

function Find-GameBuild {
    $apps = Join-Path $env:LOCALAPPDATA "PlariumPlay\StandAloneApps"
    if (-not (Test-Path $apps)) { return $null }
    Get-ChildItem $apps -Directory | ForEach-Object {
        $b = Join-Path $_.FullName "build"
        if (Test-Path (Join-Path $b "Raid.exe")) { return $b }
    } | Select-Object -First 1
}

$build = Find-GameBuild
if (-not $build) { throw "game installation not found under PlariumPlay\StandAloneApps" }
Write-Host "cleaning game folder: $build" -ForegroundColor Cyan

Write-Host "stopping game..."
foreach ($p in "Raid", "PlariumPlay", "PlariumPlay.NetHost") {
    Get-Process $p -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
}
Start-Sleep -Seconds 2

# The doorstop's loader files + any renamed backup, plus the whole BepInEx runtime.
$targets = @(
    "winhttp.dll",
    "winhttp.dll.disabled",
    "doorstop_config.ini",
    ".doorstop_version",
    "BepInEx",
    "dotnet"
)
$removed = 0
foreach ($t in $targets) {
    $path = Join-Path $build $t
    if (Test-Path $path) {
        Remove-Item $path -Recurse -Force
        Write-Host "  removed $t"
        $removed++
    }
}
if ($removed -eq 0) { Write-Host "  already clean - nothing to remove" -ForegroundColor Green }
else { Write-Host "removed $removed item(s); game folder is stock again" -ForegroundColor Green }
