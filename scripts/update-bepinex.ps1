<#
.SYNOPSIS
    Fetches a BepInEx build (binary + matching source) into vendor/ — the ONLY
    place upstream servers are ever contacted. Builds use the vendored copies.

.DESCRIPTION
    The repo vendors BepInEx (IL2CPP win-x64) so building never depends on
    builds.bepinex.dev being up:
      vendor/bepinex.zip         the binary build we ship + compile against
      vendor/bepinex-source.zip  the BepInEx sources at exactly that build's
                                 commit (the build's version string carries the
                                 hash), so the binary could be rebuilt even if
                                 upstream vanishes entirely

    This script scrapes https://builds.bepinex.dev/projects/bepinex_be for the
    newest bleeding-edge build (or the one given via -Build), downloads it, then
    downloads the matching source archive from https://github.com/BepInEx/BepInEx.

    Afterwards RETEST THE WHOLE BRIDGE (inject, /status, a battle read) before
    committing the new zips — interop generation and plugin loading both ride on
    this exact build. Derived copies (src-tauri/resources/bepinex.zip and the
    BepInEx DLLs in gamebridge/refs) are deleted so the next build restages them.

.PARAMETER Build
    Bleeding-edge build number to fetch (e.g. 785). Default: the newest listed.

.EXAMPLE
    ./scripts/update-bepinex.ps1            # latest
    ./scripts/update-bepinex.ps1 -Build 785 # a specific pin
#>
[CmdletBinding()]
param(
    [int]$Build = 0
)

$ErrorActionPreference = "Stop"
$root = Split-Path $PSScriptRoot -Parent
$buildsBase = "https://builds.bepinex.dev"

# The listing page links every artifact of every listed build; pick our flavor.
Write-Host "reading $buildsBase/projects/bepinex_be" -ForegroundColor Cyan
$page = Invoke-WebRequest -Uri "$buildsBase/projects/bepinex_be" -UseBasicParsing
$candidates = foreach ($href in $page.Links.href) {
    if ($href -match '^/projects/bepinex_be/(\d+)/BepInEx-Unity\.IL2CPP-win-x64-.+\.zip$') {
        [pscustomobject]@{ Build = [int]$Matches[1]; Href = $href }
    }
}
if (-not $candidates) { throw "no IL2CPP win-x64 builds found on the listing page - did its layout change?" }
$pick = if ($Build -gt 0) {
    $c = $candidates | Where-Object { $_.Build -eq $Build }
    if (-not $c) { throw "build $Build not on the listing page (it lists $(($candidates.Build | Measure-Object -Minimum).Minimum)..$(($candidates.Build | Measure-Object -Maximum).Maximum))" }
    $c
} else {
    $candidates | Sort-Object Build -Descending | Select-Object -First 1
}

$vendorDir = Join-Path $root "vendor"
New-Item -ItemType Directory -Force -Path $vendorDir | Out-Null

$vendored = Join-Path $vendorDir "bepinex.zip"
Write-Host "fetching build $($pick.Build): $buildsBase$($pick.Href)" -ForegroundColor Cyan
$tmp = "$vendored.download"
Invoke-WebRequest -Uri "$buildsBase$($pick.Href)" -OutFile $tmp
Move-Item $tmp $vendored -Force
Write-Host "vendored ($([math]::Round((Get-Item $vendored).Length/1MB,1)) MB) -> vendor/bepinex.zip"

# The artifact name ends "...be.<build>%2B<commit>.zip" (%2B = '+'); that commit
# pins the exact sources this binary was built from.
if ($pick.Href -notmatch '%2B([0-9a-fA-F]+)\.zip$') { throw "no commit hash in artifact name '$($pick.Href)' - cannot fetch matching sources" }
$commit = $Matches[1]
$vendoredSource = Join-Path $vendorDir "bepinex-source.zip"
Write-Host "fetching matching sources: github.com/BepInEx/BepInEx @ $commit" -ForegroundColor Cyan
$tmp = "$vendoredSource.download"
Invoke-WebRequest -Uri "https://github.com/BepInEx/BepInEx/archive/$commit.zip" -OutFile $tmp
# Unity's own DLLs that BepInEx builds against are Unity's, not sources: left out.
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
$zip = [System.IO.Compression.ZipFile]::Open((Resolve-Path $tmp), "Update")
try { @($zip.Entries | Where-Object { $_.FullName -match "/lib/Unity[^/]*\.dll$" }) | ForEach-Object { $_.Delete() } }
finally { $zip.Dispose() }
Move-Item $tmp $vendoredSource -Force
Write-Host "vendored ($([math]::Round((Get-Item $vendoredSource).Length/1MB,1)) MB) -> vendor/bepinex-source.zip"

# Drop the derived copies; the next build restages/re-extracts from the new zip.
$refDlls = @(
    "0Harmony.dll", "BepInEx.Core.dll", "BepInEx.Unity.Common.dll",
    "BepInEx.Unity.IL2CPP.dll", "Il2CppInterop.Common.dll",
    "Il2CppInterop.Runtime.dll", "MonoMod.RuntimeDetour.dll"
) | ForEach-Object { Join-Path $root "gamebridge\refs\$_" }
$derived = @(Join-Path $root "src-tauri\resources\bepinex.zip") + $refDlls
$derived | Where-Object { Test-Path $_ } | ForEach-Object {
    Remove-Item $_ -Force
    Write-Host "dropped derived copy: $($_.Substring($root.Length + 1))"
}

Write-Host "`nNow retest the whole bridge against build $($pick.Build), then commit vendor/bepinex.zip + vendor/bepinex-source.zip." -ForegroundColor Yellow
