<#
.SYNOPSIS
    Cuts a Windows release: version, gates, build, installer, drop, bump.

.DESCRIPTION
    Produces the Windows installer (NSIS) with everything the in-game bridge
    needs bundled inside it, so a target machine needs no build tools, and
    drops it into `releases/` under its version.

    What the installed program consists of:
      ruestmeister.exe                       the app (web UI compiled in)
      README.txt                        userDocs/: what this is, first run
      HISTORY.txt                       userDocs/: what changed per version
      DISCLAIMER.txt                    userDocs/: not a Plarium product, no warranty
      LICENSE.txt                       LICENSE: GNU AGPL v3.0 or later
      LICENSE-RELEASE.txt               what of the release that license covers
      THIRD_PARTY_NOTICES.txt           generated attributions (never committed)
      resources\ruestmeister_GameBridge.dll  the managed bridge plugin
      resources\ruestmeister_Loader.dll      managed load-trigger shim
      resources\ruestmeister_Payload.dll     native CLR-host payload injected into
                                        Raid.exe ("no doorstop" route)
      resources\bepinex.zip             BepInEx IL2CPP runtime (pinned)
      resources\SellfileCreator.html    the embedded SellfileCreator (one
                                        self-contained file, framed by the
                                        app's "Sellfile creator" page)

    That list is spelled out file-by-file in tauri.conf.json (bundle.resources)
    rather than globbed, so a stray file in src-tauri\resources can never end
    up on a user's machine.

    A RELEASE BUILDS FROM ZERO. `npm run clean` (both Rust workspaces) then
    `npm ci`, whose `prepare` hook installs the SellfileCreator submodule too.
    That is the point of a release build — what ships is built from the commit,
    never from whatever an incremental tree happened to be holding, and a stale
    artifact is exactly the failure nobody finds until a user does. It costs a
    full rebuild of every crate, which is the price rather than something to
    opt into.

    Two ways past it, both explicit: `-DevBuild`, which is not a release at
    all, and `-NoClean`, which is one that knowingly gives up the guarantee.

    Needs the submodule checked out: `npm run clean` fails outright without it.
    A release cannot ship without it anyway (Phase 2 throws), so the refusal
    just comes sooner.

    THE VERSION CYCLE. Between releases the tree carries a `-dev` version
    (`0.1.0-dev`). A release strips the suffix, builds `0.1.0`, and on success
    bumps to `0.1.1-dev`. That is what makes a released version unique: the
    number just shipped is gone from the tree before the script exits, so it
    can never be built twice. A failure anywhere restores the version.

    RELEASE COMMITS AND TAGS. A successful run writes two commits: "chore(release):
    X.Y.Z" (the tree the installer was built from) and "chore(release): start
    N-dev" - and tags the release commit `vX.Y.Z`, locally: a build
    handed out by hand is a release too. `npm run release:publish` is the
    optional next step that pushes it and makes the GitHub release. The run
    refuses a version whose tag already exists.

    The suffix is left alone for dev builds. tauri-bundler accepts a semver
    prerelease on the NSIS path (it drops it from the numeric
    VIProductVersion field and keeps it in FileVersion), so nothing needs to
    strip it — and a strip/restore on every fast iteration would dirty
    Cargo.toml, race a concurrent cargo build, and corrupt state on Ctrl-C.

.PARAMETER DevBuild
    Fast iteration: keeps the `-dev` version, skips the release gates, does
    not bump, and never writes to the tree. The installer is named for the
    dev version, so it is visibly not a release.

.PARAMETER SkipPlugin
    Reuse the already-staged plugin/payloads/SellfileCreator instead of
    rebuilding them. Useful when iterating on the app alone; fails if nothing
    is staged yet.

.PARAMETER SkipTests
    Skip the tests without waiting for the prompt: the Rust tests, the
    Playwright suite, lint, clippy and the unit and script tests. The static
    guards and the build itself still run. These gates are the one whole run
    before a release: no push runs a test, so a skipped one runs nowhere.

.PARAMETER NoClean
    Reuse whatever the tree already has instead of building from zero. The
    everyday default is the opposite (see "A RELEASE BUILDS FROM ZERO"), so
    this is the deliberate exception: a re-run after a release failed late, or
    an iteration where the cold rebuild costs more than it proves. What ships
    from a -NoClean run is NOT known to come from the commit alone.

.PARAMETER Bump
    Which component the tree moves to AFTER this release ships: patch, minor
    or major. Default patch, the ordinary case (0.1.0 -> 0.1.1). Use `minor`
    for a release carrying a real feature. Ignored with -DevBuild,
    which never bumps. The version this run SHIPS is always the one in the
    tree - the switch only picks the number developed against next.

.EXAMPLE
    npm run release:win

.EXAMPLE
    npm run release:win -- -Bump minor

.EXAMPLE
    npm run release:win-dev -- -SkipPlugin

.EXAMPLE
    npm run release:win-dev -- -SkipPlugin
#>
[CmdletBinding()]
param(
    [switch]$DevBuild,
    [switch]$SkipPlugin,
    [switch]$SkipTests,
    [switch]$NoClean,
    [ValidateSet('patch', 'minor', 'major')][string]$Bump = 'patch'
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

# scripts/release -> scripts -> repo root.
$root = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
. (Join-Path $root "scripts\bepinex.ps1")
. (Join-Path $root "scripts\staged-resources.ps1")
. (Join-Path $PSScriptRoot "version.ps1")
. (Join-Path $PSScriptRoot "release-common.ps1")

$pluginProject = Join-Path $root "gamebridge\ruestmeister_GameBridge.csproj"
$pluginDll = Join-Path $root "gamebridge\bin\Release\net6.0\ruestmeister_GameBridge.dll"
$resourceDir = Join-Path $root "src-tauri\resources"
$stagedDll = Join-Path $resourceDir "ruestmeister_GameBridge.dll"

# Runtime-injection artifacts (the "no doorstop in the game folder" route):
# a native CLR-host payload injected into Raid.exe + the managed load-trigger shim.
$loaderProject = Join-Path $root "clrhost-loader\ruestmeister_Loader.csproj"
$stagedClrPayload = Join-Path $resourceDir "ruestmeister_Payload.dll"
$stagedLoader = Join-Path $resourceDir "ruestmeister_Loader.dll"

# SellfileCreator, embedded in the app. Its app build is ONE self-contained
# HTML file (no external references at all), which is why the app can simply
# frame it. Built from the submodule; `-SkipPlugin` reuses whatever is staged.
$sfcRoot = Join-Path $root "SellfileCreator"
$sfcBuilt = Join-Path $sfcRoot "dist.app\index.html"
$stagedSfc = Join-Path $resourceDir "SellfileCreator.html"
# SFC's decision library - the same submodule, built as a native artifact.
# It is what lets us ask SFC for the .sfc RECIPE document instead of a
# compiled .hsf, which is the only form a safeguard rescue survives in.
$sfcEngineBuilt = Join-Path $sfcRoot "wasm\target\x86_64-pc-windows-msvc\release\sfc_engine.dll"
$stagedSfcEngine = Join-Path $resourceDir "sfc_engine.dll"

$releasesDir = Join-Path $root "releases"

function Write-Step($message) { Write-Host "`n=== $message ===" -ForegroundColor Cyan }

# Runs one gate and turns a non-zero exit into a throw. Replaces six
# copy-pasted `if ($LASTEXITCODE -ne 0) { throw }` blocks.
function Invoke-Gate {
    param([string]$Name, [scriptblock]$Body)
    Write-Step $Name
    & $Body
    if ($LASTEXITCODE -ne 0) { throw "$Name failed (exit code $LASTEXITCODE)" }
}

# Where cargo actually puts its output. CARGO_TARGET_DIR wins, then a local
# (untracked) .cargo/config.toml if a developer added one, then cargo's own
# default of <root>\target — which is the normal case.
function Resolve-TargetDir {
    # GetFullPath, not Resolve-Path: the build-paths step asks before the
    # clean build, when the folder may not exist.
    if ($env:CARGO_TARGET_DIR) { return [System.IO.Path]::GetFullPath($env:CARGO_TARGET_DIR) }
    $cargoConfig = Join-Path $root ".cargo\config.toml"
    if (Test-Path $cargoConfig) {
        $m = Select-String -Path $cargoConfig -Pattern 'target-dir\s*=\s*"(.+?)"'
        if ($m) {
            $value = $m.Matches[0].Groups[1].Value
            # Cargo resolves a relative target-dir against the workspace root.
            $full = if ([System.IO.Path]::IsPathRooted($value)) { $value } else { Join-Path $root $value }
            return [System.IO.Path]::GetFullPath($full)
        }
    }
    return (Join-Path $root "target")
}

# The plugin targets net6.0 to match the loader's runtime; any modern SDK
# can build that, but the SDK is not always on PATH.
function Resolve-Dotnet {
    $cmd = Get-Command dotnet -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    $fallback = "C:\Program Files\dotnet\dotnet.exe"
    if (Test-Path $fallback) { return $fallback }
    throw "dotnet SDK not found - install it to build the bridge plugin"
}

# cargo cannot LINK src-tauri unless every bundled resource exists, and the
# real ones are staged in Phase 2 - after the gates that compile it. So every
# missing one gets an EMPTY stand-in, read from tauri.conf.json so a resource
# added later is covered without touching this file. Zero bytes is never a
# real artifact: `Assert-Staged` refuses one, so a stand-in cannot ship.
function New-ResourceStandIns {
    New-Item -ItemType Directory -Force -Path $resourceDir | Out-Null
    foreach ($name in Get-StagedResourceNames $root) {
        $path = Join-Path $resourceDir $name
        if (-not (Test-Path $path)) { New-Item -ItemType File -Path $path | Out-Null }
    }
}

# A staged resource that is absent OR an empty stand-in is not staged.
function Assert-Staged([string]$Path, [string]$Message) {
    if (-not (Test-Path $Path) -or (Get-Item $Path).Length -eq 0) { throw $Message }
}

# Asks whether to run the tests, defaulting to YES after a short wait so
# an unattended run still gets the gate. Any keypress answers immediately.
function Read-RunTestsAnswer {
    $answered = $false
    $run = $true
    try {
        for ($i = 5; $i -gt 0; $i--) {
            Write-Host -NoNewline "`r  Run tests (Rust, e2e, lint, unit; the one whole run - pushes run none)? [Y/n]  Defaulting to Y in $i second(s)... "
            $sliceStart = [DateTime]::Now
            while (([DateTime]::Now - $sliceStart).TotalMilliseconds -lt 1000) {
                if ([Console]::KeyAvailable) {
                    $key = [Console]::ReadKey($true)
                    Write-Host ''
                    if ($key.KeyChar -eq 'n' -or $key.KeyChar -eq 'N') { $run = $false }
                    $answered = $true
                    break
                }
                Start-Sleep -Milliseconds 100
            }
            if ($answered) { break }
        }
        if (-not $answered) { Write-Host '' }
    }
    catch {
        # No console (piped/CI): take the safe default rather than failing.
        Write-Host ''
        Write-Warning "could not read console input; running the tests"
    }
    return $run
}

# ---------------------------------------------------------------------------
# Phase 0 — preflight. Cheap refusals, before anything is written or built.
# ---------------------------------------------------------------------------

$origVersion = Get-AppVersion -Root $root

if ($DevBuild) {
    # The -dev suffix rides along into the installer name.
    $buildVersion = $origVersion
}
else {
    # A release must be reproducible from a commit, and the version bump must
    # not land on top of uncommitted work.
    $dirty = & git -C $root status --porcelain
    if ($LASTEXITCODE -ne 0) { throw "git status failed - is this a checkout?" }
    if ($dirty) {
        throw "working tree is dirty - commit or stash before cutting a release:`n$($dirty -join "`n")"
    }

    # Installed apps take only an installer signed with the updater key
    # (docs/releasing.md, "Updates"). Asked now, not after half an hour.
    & node (Join-Path $root "scripts\release\update-manifest.mjs") key
    if ($LASTEXITCODE -ne 0) { throw "no updater key - nothing was built" }

    $buildVersion = Get-ReleaseVersion -Version $origVersion

    # The tag is what marks a release; the installer in releases/ is the
    # local record of one built but perhaps not yet published.
    Assert-TagFree -Dir $root -Tag "v$buildVersion"
    $already = Join-Path $releasesDir (Get-InstallerName $buildVersion)
    if (Test-Path $already) {
        throw "v$buildVersion was already built ($already) - publish it (npm run release:publish) or bump the version first"
    }
}

Write-Host "$(Get-AppName $root) $(if ($DevBuild) { 'dev build' } else { 'release' }): $origVersion -> v$buildVersion" -ForegroundColor Green

# Ask before the slow phases so an unattended run is never blocked mid-way.
$runTests = $false
if (-not $DevBuild -and -not $SkipTests) { $runTests = Read-RunTestsAnswer }

# ---------------------------------------------------------------------------
# The version transaction. Everything from here to the drop is undone on
# failure, so a broken release never leaves a half-stamped tree.
# ---------------------------------------------------------------------------

$snapshot = Save-VersionFiles -Root $root
$dropped = $false

try {
    if ($buildVersion -ne $origVersion) {
        Write-Step "Version: $origVersion -> $buildVersion"
        # Cargo.toml AND the BepInPlugin literal, together — check:version
        # holds them to exact equality, and the plugin build below bakes the
        # literal into the DLL, so this must precede it.
        Set-AppVersion -Root $root -Version $buildVersion
    }

    # -----------------------------------------------------------------------
    # No build-machine paths in what ships (docs/releasing.md). rustc gets a
    # --remap-path-prefix for every folder of this machine (CARGO_ENCODED_RUSTFLAGS,
    # flags already set kept), cl.exe a /d1trimfile per folder (_CL_), link.exe
    # /PDBALTPATH:%_PDB% (_LINK_). Computed here, never committed, and set
    # BEFORE the first build of any kind - clean, gates, payload, the
    # SellfileCreator wasm and decision library, tauri - so every compile of
    # this run sees the same flags and the tests reuse what the build reuses.
    # -----------------------------------------------------------------------
    Write-Step "Build paths (this machine's folders remapped out of what ships)"
    $buildPathsJson = & node (Join-Path $root "scripts\build-paths.mjs") --target-dir (Resolve-TargetDir)
    if ($LASTEXITCODE -ne 0) { throw "build-paths.mjs failed" }
    foreach ($var in ($buildPathsJson | ConvertFrom-Json).PSObject.Properties) {
        [Environment]::SetEnvironmentVariable($var.Name, [string]$var.Value)
        Write-Host "  $($var.Name) set"
    }

    # -----------------------------------------------------------------------
    # Phase 0.5 — the clean build. The DEFAULT for a release: what ships is
    # built from the commit rather than from whatever an incremental tree was
    # holding. `-DevBuild` is not a release, and `-NoClean` is one that gives
    # the guarantee up on purpose. Before every gate, because the gates
    # COMPILE: cleaning after them would throw away what they just built.
    #
    # BOTH TREES, but this file no longer spells out how. `npm run clean`
    # cleans the two Rust workspaces and the root `prepare` hook pulls
    # SellfileCreator's install after `npm ci`, so a release cleans and
    # installs exactly the way an everyday checkout does. Repeating the pairs
    # here is what let them drift apart in the first place.
    #
    # `npm ci` and not `npm install`: it installs the LOCKFILE, so what ships
    # is what the commit pins rather than whatever a drifted node_modules
    # happened to hold.
    # -----------------------------------------------------------------------

    if (-not $DevBuild -and -not $NoClean) {
        Write-Step "Clean build: npm run clean + npm ci (both trees)"

        Push-Location $root
        try {
            # Both Rust workspaces, and `npm ci` below pulls SellfileCreator's
            # install after it via the root `prepare` hook. The pairs live in
            # package.json so that everyday use and a release clean the same
            # way; spelling them out again here is how the two drift.
            & npm run clean
            if ($LASTEXITCODE -ne 0) { throw "npm run clean failed" }
        }
        finally { Pop-Location }

        # A cleaned tree has no staged resources to link against.
        # Phase 2 stages the real ones over these stand-ins.
        New-ResourceStandIns

        Push-Location $root
        try {
            & npm ci
            if ($LASTEXITCODE -ne 0) { throw "npm ci failed" }
        }
        finally { Pop-Location }
    }

    # -----------------------------------------------------------------------
    # Phase 1 — gates. Static guards first: a typo fails in seconds, not after
    # a full build. A release's `tauri build` runs only `build:app` (the static
    # guards, tsc, vite) through tauri.release.conf.json, so the tests and
    # lints `npm run build` would add run HERE, once, and only when asked:
    # each of them is a cold compile of the workspace after the clean.
    # -----------------------------------------------------------------------

    # The version guard is what proves the rewrite above kept both files in
    # step. It runs in dev builds too — a drifted pair breaks every build.
    Invoke-Gate "Version guard (one version, from Cargo.toml)" {
        & node (Join-Path $root "scripts\check-version.mjs")
    }
    Invoke-Gate "SSOT guard (no hardcoded game constants)" {
        & node (Join-Path $root "scripts\check-ssot.mjs")
    }
    Invoke-Gate "Manifest guard (embedded JSON is stripped)" {
        & node (Join-Path $root "scripts\check-manifests.mjs")
    }
    # The attributions ship beside the exe; generated here, from the
    # lockfiles and the submodule install this run just made, so they always
    # match what ships. Never committed.
    Invoke-Gate "Third-party notices" {
        & node (Join-Path $root "scripts\gen-third-party-notices.mjs")
    }

    if (-not $DevBuild) {
        Invoke-Gate "UI-token guard" { & node (Join-Path $root "scripts\check-ui-tokens.mjs") }
        Invoke-Gate "Set-icon guard" { & node (Join-Path $root "scripts\check-set-icons.mjs") }
        Invoke-Gate "Event codegen is current" {
            & node (Join-Path $root "scripts\gen-app-events.mjs") --check
        }
        Invoke-Gate "Checks of the local packs" { & node (Join-Path $root "scripts\pack-checks.mjs") }
        if ($runTests) {
            # A tree that has never staged its resources (a fresh clone, a cleaned
            # resources/) cannot build src-tauri for clippy or the tests below; the
            # stand-ins cover every one tauri.conf.json names. `lib_path` reads a
            # zero-byte sfc_engine.dll as "not a library", so none shadows a real build.
            New-ResourceStandIns
            # Without eslint's cache (`npm run lint` keeps one): a type-aware
            # finding in a file whose own text did not change is one a cache
            # misses, and this is the one whole run before a release.
            Invoke-Gate "Lint" { & npx eslint . }
            Invoke-Gate "Clippy" { & npm run --silent check:clippy }
            Invoke-Gate "Unit tests" { & npm run --silent test:unit }
            Invoke-Gate "Script tests" { & npm run --silent test:scripts }
            # The decision library is built HERE, before the tests, not in Phase 2
            # where the rest of it is staged. `crates/sfclink`'s tests load the real
            # library and panic when it is absent - deliberately, because a
            # wrong-sell guard that goes absent with the thing it guards is not a
            # guard. Building it in Phase 2 made that gate depend on an artifact
            # produced a hundred lines LATER, so it passed or failed on whatever a
            # previous run happened to leave on disk, and a fresh clone always
            # failed. The empty stand-in above stays: it is what lets cargo LINK
            # src-tauri, and it is a different file from this one.
            Write-Step "Building the SellfileCreator decision library"
            if (-not (Test-Path (Join-Path $sfcRoot "package.json"))) {
                throw "SellfileCreator submodule is not checked out at $sfcRoot - " +
                "run: git submodule update --init"
            }
            Push-Location $sfcRoot
            try {
                & npm run sfc-engine:build
                if ($LASTEXITCODE -ne 0) { throw "sfc_engine build failed" }
            }
            finally { Pop-Location }
            if (-not (Test-Path $sfcEngineBuilt)) {
                throw "sfc_engine build produced no library at $sfcEngineBuilt"
            }
            Invoke-Gate "Rust tests" { & cargo test --workspace --release }
            Invoke-Gate "End-to-end suite" { & npm run --silent test:e2e }
        }
        else {
            Write-Host "`nSkipping the tests." -ForegroundColor Yellow
        }
    }

    # -----------------------------------------------------------------------
    # Phase 2 — the artifacts the installer bundles.
    # -----------------------------------------------------------------------

    if (-not $SkipPlugin) {
        Write-Step "Building in-game bridge plugin"
        # The BepInEx half of gamebridge/refs comes out of the vendored zip.
        Restore-BepinexRefs $root
        $dotnet = Resolve-Dotnet
        & $dotnet build $pluginProject -c Release --nologo
        if ($LASTEXITCODE -ne 0) { throw "plugin build failed" }

        if (-not (Test-Path $pluginDll)) { throw "plugin build produced no DLL at $pluginDll" }
        New-Item -ItemType Directory -Force -Path $resourceDir | Out-Null
        Copy-Item $pluginDll $stagedDll -Force
        Write-Host "staged $((Get-Item $stagedDll).Length) bytes -> src-tauri/resources"
    }

    Assert-Staged $stagedDll "no staged plugin at $stagedDll - run without -SkipPlugin first"

    # BepInEx is bundled so the app's startup bridge check can install it into
    # the game without any downloads on the target machine. Vendored at
    # vendor/bepinex.zip (bump via scripts/update-bepinex.ps1).
    $stagedBepinex = Restore-Bepinex $root
    Write-Host "bepinex.zip staged ($([math]::Round((Get-Item $stagedBepinex).Length/1MB,1)) MB)"

    if (-not $SkipPlugin) {
        Write-Step "Building runtime-injection payloads (CLR host + loader shim)"
        $dotnet = Resolve-Dotnet

        # Native CLR-host payload (cdylib) injected into Raid.exe.
        Push-Location $root
        try {
            & cargo build --release -p clrhost-payload
            if ($LASTEXITCODE -ne 0) { throw "clrhost-payload build failed" }
        }
        finally { Pop-Location }

        $clrPayloadDll = Join-Path (Resolve-TargetDir) "release\ruestmeister_Payload.dll"
        if (-not (Test-Path $clrPayloadDll)) { throw "no CLR-host payload at $clrPayloadDll" }
        Copy-Item $clrPayloadDll $stagedClrPayload -Force
        Write-Host "staged ruestmeister_Payload.dll -> src-tauri/resources"

        # Managed load-trigger shim (references gamebridge/refs, like the plugin).
        $loaderOut = Join-Path $root "clrhost-loader\out"
        & $dotnet build $loaderProject -c Release -o $loaderOut --nologo
        if ($LASTEXITCODE -ne 0) { throw "loader shim build failed" }
        $loaderDll = Join-Path $loaderOut "ruestmeister_Loader.dll"
        if (-not (Test-Path $loaderDll)) { throw "loader shim build produced no DLL at $loaderDll" }
        Copy-Item $loaderDll $stagedLoader -Force
        Write-Host "staged ruestmeister_Loader.dll -> src-tauri/resources"
    }

    Assert-Staged $stagedClrPayload "injection payload not staged - run without -SkipPlugin first"
    Assert-Staged $stagedLoader "loader shim not staged - run without -SkipPlugin first"

    # SellfileCreator. Built from the submodule, which must actually be checked
    # out (see docs/sfc-integration.md for the clone flag). It ships whether or
    # not `sfc.embed` is on: the setting decides whether the page is OFFERED,
    # not whether the file is installed.
    #
    # Its game art is NOT in the submodule: SFC reads it from a private asset
    # pack, and a build without one quietly falls back to placeholder icons. A
    # release refuses that rather than ship a creator with no art; the pack is
    # resolved by SFC's own lookup, and SFC_REQUIRE_GAME_ASSETS makes its build
    # fail on a configured pack that lacks its ico/ folder.
    #
    # Champion portraits are the exception: SFC_HOST_CHAMP_ICONS leaves them
    # out, and our page hands the creator the portraits we already ship
    # (SellfileCreatorPage.tsx), so they are not carried twice. SFC_HOST_VERSION
    # puts our version beside the creator's wherever it shows one
    # (`1.0.50/v0.4.1`): our release pins its commit, so its own `-dev` drops.
    #
    # SFC's `npm run build` IS its optimized release build (terser, console and
    # debugger dropped, no source maps, test hooks compiled out, the wasm engine
    # in release profile) - but three variables a dev shell may carry turn
    # parts of it back into a dev or test build. They are pinned for the build
    # and restored after, and the wasm profile stamps are checked afterwards.
    if (-not $SkipPlugin) {
        Write-Step "Building embedded SellfileCreator"
        if (-not (Test-Path (Join-Path $sfcRoot "package.json"))) {
            throw "SellfileCreator submodule is not checked out at $sfcRoot - " +
            "run: git submodule update --init"
        }
        Push-Location $sfcRoot
        try {
            if (-not (Test-Path (Join-Path $sfcRoot "node_modules"))) {
                & npm install
                if ($LASTEXITCODE -ne 0) { throw "SellfileCreator npm install failed" }
            }
            $sfcPack = "$(& node scripts/tooling/print-game-assets-dir.mjs)".Trim()
            if (-not $sfcPack -and $DevBuild) {
                Write-Host "No SellfileCreator asset pack: its page gets placeholder icons" -ForegroundColor Yellow
            }
            elseif (-not $sfcPack) {
                throw "No SellfileCreator asset pack is configured - the creator would ship without game art. " +
                "See 'Icon Assets Catalogs' in SellfileCreator/docs/technical/build-and-tooling.md."
            }
            Write-Host "SellfileCreator asset pack: $sfcPack"
            $releaseEnv = @{
                SFC_REQUIRE_GAME_ASSETS  = $(if ($sfcPack) { "1" } else { $null })
                SFC_HOST_CHAMP_ICONS     = "1"        # portraits come from our page
                SFC_HOST_VERSION         = $buildVersion
                WASM_RULE_ENGINE_PROFILE = "release"  # a debug wasm is unoptimized
                NODE_ENV                 = "production"
                VITE_TEST_HOOKS          = $null      # "1" compiles the e2e hooks in
            }
            $savedEnv = @{}
            foreach ($name in $releaseEnv.Keys) {
                $savedEnv[$name] = [Environment]::GetEnvironmentVariable($name)
                [Environment]::SetEnvironmentVariable($name, $releaseEnv[$name])
            }
            try {
                & npm run build
                if ($LASTEXITCODE -ne 0) { throw "SellfileCreator build failed" }
            }
            finally {
                foreach ($name in $savedEnv.Keys) { [Environment]::SetEnvironmentVariable($name, $savedEnv[$name]) }
            }
            # The wasm builds stamp the profile that produced them; anything but
            # `release` means the embedded engine is a debug build.
            foreach ($stamp in ".rule-engine-profile", ".rule-engine-dsim-profile") {
                $stampPath = Join-Path $sfcRoot "src\lib\wasm\generated\$stamp"
                $wasmProfile = if (Test-Path $stampPath) { (Get-Content $stampPath -Raw).Trim() } else { "<missing>" }
                if ($wasmProfile -ne "release") { throw "SellfileCreator wasm $stamp is '$wasmProfile', not release" }
            }
        }
        finally { Pop-Location }

        if (-not (Test-Path $sfcBuilt)) { throw "SellfileCreator build produced no HTML at $sfcBuilt" }
        Copy-Item $sfcBuilt $stagedSfc -Force
        Write-Host "staged SellfileCreator.html ($([math]::Round((Get-Item $stagedSfc).Length/1MB,1)) MB) -> src-tauri/resources"

        # The decision library. A SEPARATE build from the app bundle above
        # (cargo, not vite), and not optional: it is what decides keep/sell,
        # so shipping without it means no sellfile verdicts at all. Hence the
        # throw below rather than dev's warning - a release that quietly
        # dropped this would look fine until a user pushed a sellfile.
        #
        # Phase 1 BUILT it when the tests ran (the Rust tests load it); a run
        # without them, or a -DevBuild, builds it here. Never the one lying
        # there: an everyday build of it carries this machine's paths.
        Write-Step "Staging the SellfileCreator decision library"
        if (-not $runTests) {
            Push-Location $sfcRoot
            try {
                & npm run sfc-engine:build
                if ($LASTEXITCODE -ne 0) { throw "sfc_engine build failed" }
            }
            finally { Pop-Location }
        }
        if (-not (Test-Path $sfcEngineBuilt)) {
            throw "sfc_engine build produced no library at $sfcEngineBuilt"
        }
        Copy-Item $sfcEngineBuilt $stagedSfcEngine -Force
        Write-Host "staged sfc_engine.dll ($([math]::Round((Get-Item $stagedSfcEngine).Length/1MB,1)) MB) -> src-tauri/resources"
    }

    Assert-Staged $stagedSfc "no staged SellfileCreator at $stagedSfc - run without -SkipPlugin first"
    Assert-Staged $stagedSfcEngine "no staged decision library at $stagedSfcEngine - run without -SkipPlugin first"
    Assert-Staged (Join-Path $resourceDir "THIRD_PARTY_NOTICES.txt") "third-party notices were not generated"

    # tauri.conf.json names every bundled resource explicitly, so a leftover
    # here cannot reach a user - but a stale file (an old build, a renamed
    # artifact) is still confusing to find in a staging folder. Say so and drop it.
    $expected = @(Get-StagedResourceNames $root)
    Get-ChildItem $resourceDir -File | Where-Object { $expected -notcontains $_.Name } | ForEach-Object {
        Write-Host "removing stale staged file: $($_.Name)" -ForegroundColor Yellow
        Remove-Item $_.FullName -Force
    }

    # -----------------------------------------------------------------------
    # Phase 3 — the installer.
    # -----------------------------------------------------------------------

    Write-Step "Building app installer"
    Push-Location $root
    try {
        # A release ran its tests and lints in Phase 1 (or was told not to),
        # so beforeBuildCommand drops to `build:app`; a -DevBuild keeps the
        # full `npm run build` chain, its only gate.
        if ($DevBuild) { npm run tauri build }
        else {
            # Built without the key, then packed with it: a dependency's build
            # script never runs beside the key.
            npm run tauri build -- --no-bundle --config src-tauri/tauri.release.conf.json
            if ($LASTEXITCODE -ne 0) { throw "tauri build failed" }
            $env:TAURI_SIGNING_PRIVATE_KEY = Join-Path $HOME ".config\ruestmeister\updater.key"
            # --ci: a key without a password is used as it is, not asked about.
            try { npm run tauri -- bundle --ci --config src-tauri/tauri.release.conf.json }
            finally { Remove-Item Env:TAURI_SIGNING_PRIVATE_KEY }
        }
        if ($LASTEXITCODE -ne 0) { throw "tauri build failed" }
    }
    finally { Pop-Location }

    $targetDir = Resolve-TargetDir

    # -----------------------------------------------------------------------
    # Phase 4 — ship check. The manifests' annotations - which include notes
    # taken while probing a live account - are stripped by every toolchain
    # before embedding (gamelink/build.rs, src-tauri/build.rs, the vite plugin,
    # the plugin's pre-build step). This is the check that they really are gone
    # from what ships, rather than a claim in four comment blocks.
    # -----------------------------------------------------------------------

    Write-Step "Ship check (no manifest annotations in the binaries)"

    # Markers are READ OUT of the manifests rather than written here: a
    # hardcoded one silently passes forever the day that particular annotation
    # is deleted. A marker is the start of the note's TEXT, not its key: plaCast's
    # own names file, compiled in with its reader, has a `_comment` too.
    $markers = @()
    foreach ($m in (Get-Content (Join-Path $root "shared\embedded-manifests.json") -Raw | ConvertFrom-Json).manifests) {
        $json = Get-Content (Join-Path $root ($m.path -replace '/', '\')) -Raw -Encoding UTF8
        # One leading underscore = annotation; two = data, which is SUPPOSED to ship.
        # Plain ASCII without escapes, so it reads the same in every encoding.
        $note = ([regex]'"(_[A-Za-z0-9][A-Za-z0-9]*)"\s*:\s*\[?\s*"([ !#-\[\]-~]{30,60})').Match($json)
        if (-not $note.Success) {
            if ($json -match '"_[A-Za-z0-9][A-Za-z0-9]*"\s*:') { throw "$($m.path): no annotation text the ship check can look for" }
            continue
        }
        $markers += [pscustomobject]@{ Manifest = $m.path; Key = $note.Groups[1].Value; Text = $note.Groups[2].Value }
    }
    if (-not $markers) { throw "no annotations found in any manifest - the ship check has nothing to look for" }
    $markers | ForEach-Object { Write-Host "  looking for $($_.Key) of $($_.Manifest): $($_.Text)" }

    # ISO-8859-1 maps every byte to one char, so a whole binary searches as one
    # string - no per-byte pipeline over 30 MB. (Not ::Latin1, which Windows
    # PowerShell 5.1 does not have.)
    $latin1 = [System.Text.Encoding]::GetEncoding(28591)
    $shipped = @(
        (Join-Path $targetDir "release\ruestmeister.exe"),
        $stagedDll,
        $stagedClrPayload
    ) | Where-Object { Test-Path $_ }
    foreach ($file in $shipped) {
        $text = $latin1.GetString([System.IO.File]::ReadAllBytes($file))
        foreach ($marker in $markers) {
            if ($text.Contains($marker.Text)) {
                throw "annotation '$($marker.Key)' ($($marker.Manifest)) leaked into $file - the strip step did not run"
            }
        }
        Write-Host "  clean: $(Split-Path $file -Leaf)"
    }

    # The privacy scan (docs/releasing.md, "No build-machine paths"): every
    # file the installer packs - the exe, each bundled resource, the user docs
    # - and the installer itself, searched for this machine's folders, user
    # name and private patterns. The installer's payload is compressed, which
    # is why what it packs is scanned one by one. Any finding stops the
    # release before the installer reaches releases/.
    $installerName = Get-InstallerName $buildVersion
    $built = Join-Path $targetDir "release\bundle\nsis\$(Get-BuiltInstallerName $root $buildVersion)"
    $conf = Get-Content (Join-Path $root "src-tauri\tauri.conf.json") -Raw -Encoding UTF8 | ConvertFrom-Json
    $packed = @(Join-Path $targetDir "release\ruestmeister.exe") +
        @($conf.bundle.resources.PSObject.Properties.Name | ForEach-Object { Join-Path $root "src-tauri\$_" }) +
        @($built | Where-Object { Test-Path $_ })
    Invoke-Gate "Privacy scan (no build-machine paths in what ships)" {
        & node (Join-Path $root "scripts\check-shipped.mjs") --target-dir $targetDir @packed
    }

    # -----------------------------------------------------------------------
    # Phase 5 — drop the installer where releases are kept.
    # -----------------------------------------------------------------------

    Write-Step "Artifacts"
    if (-not (Test-Path $built)) {
        # Defensive: if tauri ever changes its naming, fail loudly rather than
        # silently dropping nothing.
        $nsisDir = Join-Path $targetDir "release\bundle\nsis"
        $found = Get-ChildItem $nsisDir -Filter '*-setup.exe' -ErrorAction SilentlyContinue
        throw "expected installer not found at $built (nsis dir holds: $($found.Name -join ', '))"
    }

    New-Item -ItemType Directory -Force -Path $releasesDir | Out-Null
    $drop = Join-Path $releasesDir $installerName
    Copy-Item -LiteralPath $built -Destination $drop -Force
    if (-not $DevBuild) {
        Copy-Item -LiteralPath "$built.sig" -Destination "$drop.sig" -Force
        & node (Join-Path $root "scripts\release\update-manifest.mjs") verify $drop $buildVersion
        if ($LASTEXITCODE -ne 0) { throw "the installer's signature does not hold - installed apps would refuse it" }
    }
    Write-Host ("  {0}  ({1:N1} MB)" -f $drop, ((Get-Item $drop).Length / 1MB)) -ForegroundColor Green
    $dropped = $true
}
finally {
    # `finally`, not `catch`: Ctrl-C runs only this.
    if (-not $dropped -and -not $DevBuild) {
        Write-Warning "release not finished - restoring version $origVersion"
        Restore-VersionFiles -Snapshot $snapshot
    }
}

# ---------------------------------------------------------------------------
# Phase 6 — bump, OUTSIDE the try. A bump that failed inside it would be
# undone by the catch, restoring the version that was just shipped: the one
# state that breaks "a released version is never built twice".
# ---------------------------------------------------------------------------

if (-not $DevBuild) {
    # The release commit: the tree exactly as the installer was built from it,
    # version X.Y.Z included. The tree was clean at the start, so `add -u`
    # stages only this run's own edits. It is tagged here, locally: a build
    # handed out by hand is a release too, and the release-notes catch-up
    # counts tags. Publishing (pushing it) is the separate, optional step.
    Write-Step "Release commit and tag v$buildVersion"
    Invoke-GitChecked -C $root add -u
    Invoke-GitChecked -C $root commit -q -m "chore(release): $buildVersion"
    $releaseCommit = [string](& git -C $root rev-parse HEAD)
    Invoke-GitChecked -C $root tag -a "v$buildVersion" $releaseCommit -m "$(Get-AppName $root) $buildVersion"

    $next = Get-NextDevVersion -ReleaseVersion $buildVersion -Bump $Bump
    Write-Step "Next development version: $next"
    Set-AppVersion -Root $root -Version $next
    # Prove the bumped pair is still consistent, so the next build is not the
    # one that discovers a bad rewrite.
    & node (Join-Path $root "scripts\check-version.mjs")
    if ($LASTEXITCODE -ne 0) { throw "version guard failed after the bump - fix Cargo.toml / GameBridgePlugin.cs by hand" }
    Invoke-GitChecked -C $root add -u
    Invoke-GitChecked -C $root commit -q -m "chore(release): start $next"

    # The hand-over to publish-release.ps1.
    $manifest = [ordered]@{
        version   = $buildVersion
        installer = $installerName
        commit    = $releaseCommit
    }
    $manifest | ConvertTo-Json | Set-Content -Path (Get-ReleaseManifestPath $releasesDir $buildVersion) -Encoding ASCII

    Write-Host "`nBuilt v$buildVersion from $($releaseCommit.Substring(0, 8)). Tree is now $next." -ForegroundColor Green
    Write-Host "Tagged v$buildVersion locally. To put it on GitHub: npm run release:publish" -ForegroundColor Yellow
}
