<#
.SYNOPSIS
    The bridge port the app is actually configured for — the one place the
    PowerShell scripts agree on it (the JS twin is scripts/bridge-port.mjs).

.DESCRIPTION
    Reads ports.bridge from the user's config (%APPDATA%\ruestmeister\
    config.toml) so tooling keeps working when the port has been changed, and
    falls back to the shipped default.

    Dot-source it:  . "$PSScriptRoot\bridge-port.ps1"
#>

# The shipped constants, read from shared/app-consts.json — the one spelling
# Rust, TS and the plugin are generated from, so these cannot drift.
$script:AppConsts = (Get-Content (Join-Path $PSScriptRoot "..\shared\app-consts.json") -Raw | ConvertFrom-Json).consts
$script:DefaultBridgePort = [int]$script:AppConsts.DEFAULT_BRIDGE_PORT.value

# Drops the app's bridge stamp from a bundle's plugins folder. The stamp
# describes the bytes the APP deployed; a script that copies another plugin
# in calls this, so the app hashes what is really installed instead of
# trusting a stamp for a plugin that is gone (the app also checks length and
# write time, so this is belt and braces).
function Remove-BridgeStamp([string]$PluginsDir) {
    Remove-Item (Join-Path $PluginsDir $script:AppConsts.BRIDGE_STAMP_FILE.value) -ErrorAction SilentlyContinue
}

# The header every request to the bridge carries (crates/gamelink/src/key.rs).
# The app makes the key at its first start; a script that starts the game
# without it makes one the same way.
function Get-BridgeHeaders {
    $file = Join-Path $env:LOCALAPPDATA "ruestmeister\$($script:AppConsts.BRIDGE_KEY_FILE.value)"
    if (-not (Test-Path $file)) {
        New-Item -ItemType Directory -Force -Path (Split-Path $file) | Out-Null
        $bytes = [byte[]]::new(32)
        [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
        [System.IO.File]::WriteAllText($file, -join ($bytes | ForEach-Object { $_.ToString("x2") }))
    }
    return @{ $script:AppConsts.BRIDGE_KEY_HEADER.value = [System.IO.File]::ReadAllText($file).Trim() }
}

# Has Plarium Play start the game. ELECTRON_RUN_AS_NODE (VS Code's extension
# host sets it) breaks the launcher's preloader, so it goes first; the
# arguments are game facts and live in shared/game-surface.json.
function Start-GameFromLauncher {
    Remove-Item Env:\ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
    $surface = Get-Content (Join-Path $PSScriptRoot "..\shared\game-surface.json") -Raw -Encoding UTF8 | ConvertFrom-Json
    Start-Process (Join-Path $env:LOCALAPPDATA "PlariumPlay\PlariumPlay.exe") -ArgumentList $surface.launcher.startArgs
}

function Resolve-BridgePort {
    $cfg = Join-Path $env:APPDATA "ruestmeister\config.toml"
    if (Test-Path $cfg) {
        $text = Get-Content $cfg -Raw
        # Only the [ports] section — other sections may carry a `bridge` key.
        $section = [regex]::Match($text, '(?ms)^\s*\[ports\](.*?)(?=^\s*\[|\z)')
        if ($section.Success) {
            $m = [regex]::Match($section.Groups[1].Value, '(?m)^\s*bridge\s*=\s*(\d+)')
            if ($m.Success) { return [int]$m.Groups[1].Value }
        }
    }
    return $script:DefaultBridgePort
}
