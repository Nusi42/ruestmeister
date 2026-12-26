<#
.SYNOPSIS
  The app version, read and written in the two places that carry it.

.DESCRIPTION
  The version lives ONCE, in `[workspace.package]` of the root Cargo.toml —
  every crate inherits it and the installer takes it from there. The one copy
  that cannot be avoided is the BepInEx plugin attribute, because C# cannot
  read Cargo.toml; `scripts/check-version.mjs` holds the two to exact equality
  and fails the build if they drift.

  So a version change is never one edit. Set-AppVersion makes it one CALL,
  which is the only way the pair stays consistent through a release.

  Dot-source it:  . (Join-Path $PSScriptRoot 'version.ps1')
#>

Set-StrictMode -Version Latest

# The two files that spell the version. Everything else inherits.
function Get-VersionFilePaths {
    param([Parameter(Mandatory)][string]$Root)
    return @{
        Cargo  = Join-Path $Root 'Cargo.toml'
        Plugin = Join-Path $Root 'gamebridge\src\GameBridgePlugin.cs'
    }
}

<#
.SYNOPSIS
  The version from `[workspace.package]`, and nothing else.
.DESCRIPTION
  Scoped to that table specifically: [workspace.dependencies] is full of
  `version = "..."` lines, and matching one of those would silently release
  the wrong number. Mirrors check-version.mjs's `table()` helper, which cuts
  at the next `[section]` header.
#>
function Get-AppVersion {
    param([Parameter(Mandatory)][string]$Root)

    $cargoPath = (Get-VersionFilePaths -Root $Root).Cargo
    $raw = [System.IO.File]::ReadAllText($cargoPath)

    # Tempered dot: walk forward from the header but never cross into the next
    # table, so only this table's `version =` can match.
    $m = [regex]::Match(
        $raw,
        '(?ms)^\[workspace\.package\](?:(?!^\[).)*?^\s*version\s*=\s*"([^"]+)"')
    if (-not $m.Success) {
        throw "no version under [workspace.package] in $cargoPath"
    }
    return $m.Groups[1].Value
}

<#
.SYNOPSIS
  Writes a version into BOTH files, or neither.
.DESCRIPTION
  Both rewrites are computed and proven to have matched BEFORE anything is
  written: a half-applied version (Cargo bumped, plugin not) fails the next
  build with a confusing error, and the failure would be in a file the caller
  never mentioned.
#>
function Set-AppVersion {
    param(
        [Parameter(Mandatory)][string]$Root,
        [Parameter(Mandatory)][string]$Version
    )

    $paths = Get-VersionFilePaths -Root $Root
    $cargoRaw = [System.IO.File]::ReadAllText($paths.Cargo)
    $pluginRaw = [System.IO.File]::ReadAllText($paths.Plugin)

    # A MatchEvaluator, never a '$1...$2' replacement STRING: with a literal,
    # "$1" followed by a version starting in a digit reads as capture group
    # $10 — which does not exist, so the whole line is replaced by the
    # version alone. (Verified: it turns the attribute into `$10.2.0")]`.)
    $substitute = { param($m) $m.Groups[1].Value + $Version + $m.Groups[2].Value }

    # Cargo.toml — the same tempered-dot scope Get-AppVersion reads through.
    $cargoNew = [regex]::Replace(
        $cargoRaw,
        '(?ms)(^\[workspace\.package\](?:(?!^\[).)*?^\s*version\s*=\s*")[^"]+(")',
        $substitute,
        1)
    if ($cargoNew -eq $cargoRaw) {
        throw "version rewrite matched nothing in $($paths.Cargo)"
    }

    # GameBridgePlugin.cs — the third BepInPlugin argument:
    #   [BepInPlugin(PluginId, "ruestmeister Game Bridge", "0.1.0")]
    $pluginNew = [regex]::Replace(
        $pluginRaw,
        '(\[BepInPlugin\(\s*[^,]+,\s*"[^"]*"\s*,\s*")[^"]+(")',
        $substitute,
        1)
    if ($pluginNew -eq $pluginRaw) {
        throw "BepInPlugin version rewrite matched nothing in $($paths.Plugin)"
    }

    # UTF-8 without BOM: how both files are stored today, and a BOM on
    # Cargo.toml upsets some TOML readers.
    $enc = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($paths.Cargo, $cargoNew, $enc)
    [System.IO.File]::WriteAllText($paths.Plugin, $pluginNew, $enc)

    # Every workspace crate inherits the version, so Cargo.lock records it too.
    # Refreshing it here keeps the three in step - otherwise the next cargo
    # command rewrites the lock mid-build and the tree is dirty at the point
    # the release is meant to be reproducible. --offline: this only renumbers
    # local packages, it must never reach for the network.
    #
    # cargo prints its ordinary progress ("Locking 10 packages...") on stderr.
    # Windows PowerShell 5.1 - the host `npm run release:win` launches - turns
    # any redirected native stderr into a NativeCommandError, so under the
    # caller's `$ErrorActionPreference = "Stop"` a perfectly good update
    # aborted the release. Dropping the preference to Continue for the length
    # of the call is what actually suppresses that; `2> $null` and `*> $null`
    # do NOT (the throw happens before the target matters). Success is the
    # exit code, so that is what we check.
    Push-Location $Root
    try {
        $prevEap = $ErrorActionPreference
        $ErrorActionPreference = 'Continue'
        try {
            & cargo update --workspace --offline 2>&1 | Out-Null
        }
        finally { $ErrorActionPreference = $prevEap }
        if ($LASTEXITCODE -ne 0) { throw "cargo update --workspace --offline failed (exit code $LASTEXITCODE)" }
    }
    finally { Pop-Location }
}

<#
.SYNOPSIS
  Snapshots both files' bytes so a failed release can put them back exactly.
.DESCRIPTION
  Restoring by re-deriving the old version would reformat whatever the regex
  touched and lose any unrelated in-flight edit. Bytes go back as bytes.
#>
function Save-VersionFiles {
    param([Parameter(Mandatory)][string]$Root)

    $paths = Get-VersionFilePaths -Root $Root
    $lockPath = Join-Path $Root "Cargo.lock"
    return @{
        Cargo      = [System.IO.File]::ReadAllText($paths.Cargo)
        Plugin     = [System.IO.File]::ReadAllText($paths.Plugin)
        Lock       = [System.IO.File]::ReadAllText($lockPath)
        CargoPath  = $paths.Cargo
        PluginPath = $paths.Plugin
        LockPath   = $lockPath
    }
}

<# Puts back what Save-VersionFiles took. #>
function Restore-VersionFiles {
    param([Parameter(Mandatory)][hashtable]$Snapshot)

    $enc = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($Snapshot.CargoPath, $Snapshot.Cargo, $enc)
    [System.IO.File]::WriteAllText($Snapshot.PluginPath, $Snapshot.Plugin, $enc)
    # The lock records the inherited version, so it is part of the same undo.
    [System.IO.File]::WriteAllText($Snapshot.LockPath, $Snapshot.Lock, $enc)
}

<#
.SYNOPSIS
  "0.1.0-dev" -> "0.1.0". The version a release actually ships.
#>
function Get-ReleaseVersion {
    param([Parameter(Mandatory)][string]$Version)

    $release = ($Version -split '-', 2)[0]
    if ($release -notmatch '^\d+\.\d+\.\d+$') {
        throw "version '$Version' does not strip to x.y.z (got '$release')"
    }
    return $release
}

<#
.SYNOPSIS
  "0.1.0" -> "0.1.1-dev" (patch), "0.2.0-dev" (minor), "1.0.0-dev" (major).
.DESCRIPTION
  The bump is what makes a released version unique: it happens the moment a
  release succeeds, so the number just shipped can never be built again.

  Which component moves is the caller's choice, because the answer differs per
  release - the ordinary case steps PATCH (0.1.0, 0.1.1, 0.1.2), and a release
  carrying a real feature steps MINOR. Everything below the bumped component
  resets to 0; leaving it in place is how you get a 0.2.7 that nobody can
  explain.
#>
function Get-NextDevVersion {
    param(
        [Parameter(Mandatory)][string]$ReleaseVersion,
        [ValidateSet('patch', 'minor', 'major')][string]$Bump = 'patch'
    )

    if ($ReleaseVersion -notmatch '^(\d+)\.(\d+)\.(\d+)$') {
        throw "cannot bump '$ReleaseVersion' - expected x.y.z"
    }
    $major, $minor, $patch = [int]$Matches[1], [int]$Matches[2], [int]$Matches[3]

    switch ($Bump) {
        'major' { $major++; $minor = 0; $patch = 0 }
        'minor' { $minor++; $patch = 0 }
        'patch' { $patch++ }
    }
    return "{0}.{1}.{2}-dev" -f $major, $minor, $patch
}
