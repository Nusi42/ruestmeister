# BepInEx (IL2CPP win-x64) is VENDORED at vendor/bepinex.zip — builds never
# touch the network. To bump the pinned version, run scripts/update-bepinex.ps1
# (which holds the upstream URL) and retest the whole bridge.
#
# The zip is bundled as src-tauri/resources/bepinex.zip so the app's "Set up
# game bridge" installs it without downloads on the target machine; it is also
# the compile-time source for the BepInEx half of gamebridge/refs (the
# game's half: scripts/refs-sync.mjs).
# Dot-source this file: . scripts/bepinex.ps1

function Get-VendoredBepinex([string]$repoRoot) {
    $vendored = Join-Path $repoRoot "vendor\bepinex.zip"
    if (-not (Test-Path $vendored)) {
        throw "vendored BepInEx missing at $vendored - restore it from git, or fetch it with scripts/update-bepinex.ps1"
    }
    return $vendored
}

# Returns the staged zip's path, copying it from vendor/ when missing or stale.
function Restore-Bepinex([string]$repoRoot) {
    $vendored = Get-VendoredBepinex $repoRoot
    $resourceDir = Join-Path $repoRoot "src-tauri\resources"
    $staged = Join-Path $resourceDir "bepinex.zip"
    if (-not (Test-Path $staged) -or (Get-Item $staged).Length -ne (Get-Item $vendored).Length) {
        New-Item -ItemType Directory -Force -Path $resourceDir | Out-Null
        Copy-Item $vendored $staged -Force
        Write-Host "staged vendored bepinex.zip -> src-tauri/resources" -ForegroundColor Cyan
    }
    return $staged
}

# The C# projects compile against gamebridge/refs, none of it committed: the
# game's half is copied from what the installed game made, the BepInEx runtime
# DLLs come out of the vendored zip, so the plugin always compiles against
# exactly the BepInEx build we ship.
function Restore-BepinexRefs([string]$repoRoot) {
    $refsDir = Join-Path $repoRoot "gamebridge\refs"
    $names = @(
        "0Harmony.dll", "BepInEx.Core.dll", "BepInEx.Unity.Common.dll",
        "BepInEx.Unity.IL2CPP.dll", "Il2CppInterop.Common.dll",
        "Il2CppInterop.Runtime.dll", "MonoMod.RuntimeDetour.dll"
    )
    & node (Join-Path $repoRoot "scripts\refs-sync.mjs") --missing
    if ($LASTEXITCODE -ne 0) { throw "the game's libraries are missing (see above)" }
    $missing = @($names | Where-Object { -not (Test-Path (Join-Path $refsDir $_)) })
    if ($missing.Count -eq 0) { return }
    $zipPath = Get-VendoredBepinex $repoRoot
    New-Item -ItemType Directory -Force -Path $refsDir | Out-Null
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $zip = [System.IO.Compression.ZipFile]::OpenRead($zipPath)
    try {
        foreach ($name in $missing) {
            $entry = $zip.Entries | Where-Object { $_.FullName -eq "BepInEx/core/$name" } | Select-Object -First 1
            if (-not $entry) { throw "vendored bepinex.zip has no BepInEx/core/$name - wrong/corrupt zip?" }
            [System.IO.Compression.ZipFileExtensions]::ExtractToFile($entry, (Join-Path $refsDir $name), $true)
        }
    }
    finally { $zip.Dispose() }
    Write-Host "extracted $($missing.Count) BepInEx compile refs from the vendored zip -> gamebridge/refs" -ForegroundColor Cyan
}
