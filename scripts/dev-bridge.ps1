<#
.SYNOPSIS
    Dev pre-step for `npm run tauri dev`: builds the in-game bridge (plugin +
    loader shim + native payload), stages the app's bundled resources, and syncs
    the freshly-built plugin into our runtime bundle, so the app's "Start game"
    injects the LATEST bridge.

.DESCRIPTION
    Runs as tauri's beforeDevCommand (before Vite). It does BUILD + STAGE + SYNC
    only — it does NOT launch or inject; the app's "Start game" button does that
    (and, because the game is stopped here, it injects the fresh plugin we just
    synced).

    Staging: tauri.conf.json names src-tauri/resources/* as bundle resources and
    the tauri build script requires them to EXIST even for a dev build, so on a
    clean clone this script stages them (our build outputs + the vendored BepInEx
    zip) before cargo runs. release/release-win.ps1 restages release builds for shipping.

    Never blocks the UI: any failure is a warning and the script still exits 0, so
    `tauri dev` always comes up (you just get the previously-synced plugin).
#>
[CmdletBinding()]
param()
$root = Split-Path $PSScriptRoot -Parent
. (Join-Path $PSScriptRoot "bepinex.ps1")
. (Join-Path $PSScriptRoot "staged-resources.ps1")
. (Join-Path $PSScriptRoot "bridge-port.ps1")

try {
    # The app cannot compile without these (tauri.conf.json bundle.resources) —
    # when any is missing we always build + stage, whatever else is skippable.
    $resourceDir = Join-Path $root "src-tauri\resources"
    $stagedNames = @(Get-StagedResourceNames $root)
    $resourcesMissing = @($stagedNames | Where-Object { -not (Test-Path (Join-Path $resourceDir $_)) }).Count -gt 0

    # The embedded SellfileCreator. cargo cannot build unless the resource file
    # EXISTS, so a tree that cannot produce a creator still gets a stand-in
    # marked for `sfc_html_path`: seeing that marker the app ignores the file
    # and resolves the newest dist* build in the submodule itself.
    # The creator itself is built from the submodule when its SOURCES changed,
    # so `tauri dev` picks up an SFC commit without anyone remembering to run a
    # second command - the DLL below already worked that way, and a tree where
    # only half the pair rebuilds ships a creator and a decision library that
    # disagree about the wire (the embedded creator was
    # 13 commits behind, still saying "Push {client} Sellfile", and pushed a
    # document the app judged differently).
    #
    # Unlike cargo, vite has no cheap no-op - it re-transforms all 4000 modules
    # whether or not anything changed (~15s measured) - so it CANNOT run
    # unconditionally. Hence an mtime gate of our own: the newest tracked source
    # against the built index.html, mirroring
    # scripts/tooling/ensure-rule-engine-wasm.mjs in the submodule.
    $sfcRoot = Join-Path $root "SellfileCreator"
    $sfcBuilt = Join-Path $sfcRoot "dist.app\index.html"
    if (Test-Path (Join-Path $sfcRoot "package.json")) {
        # src/ plus the manifests that change the OUTPUT (vite config, deps,
        # the presets and shared JSON the build inlines). node_modules and the
        # build outputs themselves are excluded or the gate never settles.
        # src/lib/wasm/generated/ is EXCLUDED though it lives under src/: the
        # creator's own build regenerates it (wasm:ensure), so counting it as a
        # source would stamp it newer than the dist.app it just produced and
        # re-arm this gate on every start - a rebuild loop, not a gate.
        $sfcGenerated = [System.IO.Path]::GetFullPath((Join-Path $sfcRoot "src\lib\wasm\generated"))
        $sfcSources = @(
            Get-ChildItem (Join-Path $sfcRoot "src") -Recurse -File -ErrorAction SilentlyContinue |
                Where-Object { -not $_.FullName.StartsWith($sfcGenerated, [StringComparison]::OrdinalIgnoreCase) }
            Get-ChildItem $sfcRoot -File -Filter "*.json" -ErrorAction SilentlyContinue
            Get-ChildItem $sfcRoot -File -Filter "vite.config.*" -ErrorAction SilentlyContinue
            Get-ChildItem (Join-Path $sfcRoot "presets") -Recurse -File -ErrorAction SilentlyContinue
        )
        $newestSource = ($sfcSources | Measure-Object -Property LastWriteTimeUtc -Maximum).Maximum
        $builtAt = if (Test-Path $sfcBuilt) { (Get-Item $sfcBuilt).LastWriteTimeUtc } else { $null }
        if ($null -ne $newestSource -and ($null -eq $builtAt -or $newestSource -gt $builtAt)) {
            Write-Host "dev-bridge: SellfileCreator sources changed - rebuilding" -ForegroundColor DarkGray
            Push-Location $sfcRoot
            try {
                if (-not (Test-Path (Join-Path $sfcRoot "node_modules"))) { & npm install }
                # Built for us: no champion portraits, the page hands it ours
                # (SellfileCreatorPage.tsx), and our version beside its own;
                # same as the release build.
                $savedHostIcons = $env:SFC_HOST_CHAMP_ICONS
                $savedHostVersion = $env:SFC_HOST_VERSION
                $env:SFC_HOST_CHAMP_ICONS = "1"
                . (Join-Path $root "scripts/release/version.ps1")
                $env:SFC_HOST_VERSION = Get-AppVersion -Root $root
                try { & npm run build }
                finally {
                    $env:SFC_HOST_CHAMP_ICONS = $savedHostIcons
                    $env:SFC_HOST_VERSION = $savedHostVersion
                }
                # Never block the dev server: a creator that will not build costs
                # the embedded page, not the app.
                if ($LASTEXITCODE -ne 0) { Write-Warning "dev-bridge: SellfileCreator build failed - the app keeps the previous creator" }
            }
            catch { Write-Warning "dev-bridge: SellfileCreator build failed - $_" }
            finally { Pop-Location }
        }
    }

    # Stage the real build when there is one. Same size+write-time comparison as
    # the DLL below, and for the same reason: an unconditional copy of a 14 MB
    # file bumps the resource mtime and relinks the app on every no-op start.
    $stagedSfc = Join-Path $resourceDir "SellfileCreator.html"
    if (Test-Path $sfcBuilt) {
        New-Item -ItemType Directory -Force -Path $resourceDir | Out-Null
        $builtSfcItem = Get-Item $sfcBuilt
        $stagedSfcNow = if (Test-Path $stagedSfc) { Get-Item $stagedSfc } else { $null }
        $sfcStageIsStale = $null -eq $stagedSfcNow -or
            $builtSfcItem.Length -ne $stagedSfcNow.Length -or
            $builtSfcItem.LastWriteTimeUtc -ne $stagedSfcNow.LastWriteTimeUtc
        if ($sfcStageIsStale) {
            try {
                Copy-Item $sfcBuilt $stagedSfc -Force -ErrorAction Stop
                Write-Host "dev-bridge: staged SellfileCreator.html ($([math]::Round($builtSfcItem.Length/1MB,1)) MB)" -ForegroundColor DarkGray
            }
            catch { Write-Warning "dev-bridge: could not stage SellfileCreator.html (is the app still running?) - it keeps the previously staged one" }
        }
    }
    elseif (-not (Test-Path $stagedSfc)) {
        New-Item -ItemType Directory -Force -Path $resourceDir | Out-Null
        Set-Content -Path $stagedSfc -NoNewline -Value @'
<!-- ruestmeister:sfc-placeholder -->
<!doctype html>
<!-- Dev stand-in, so cargo has the resource it requires. The app ignores this
     file (the marker above) and frames the newest creator in the
     SellfileCreator submodule instead; scripts/release/release-win.ps1 stages the
     real one for a shipped build. -->
<title>SellfileCreator (dev stand-in)</title>
'@
        Write-Host "dev-bridge: staged the SellfileCreator dev stand-in (the app resolves the submodule's newest build)" -ForegroundColor DarkGray
    }

    # The third-party notices are generated at release time only; cargo just
    # needs the resource to exist, so a dev tree gets an empty stand-in.
    $stagedNotices = Join-Path $resourceDir "THIRD_PARTY_NOTICES.txt"
    if (-not (Test-Path $stagedNotices)) {
        New-Item -ItemType Directory -Force -Path $resourceDir | Out-Null
        New-Item -ItemType File -Path $stagedNotices | Out-Null
    }

    # SFC's decision library. BUILT here, like every other source we own, so
    # `tauri dev` picks up a submodule change without anyone remembering to
    # run a second command.
    #
    # cargo IS the change detection: it fingerprints the crate's sources and a
    # no-op finishes in well under a second, so there is no mtime scan of our
    # own here. A second one could only ever disagree with cargo's, and the
    # way it would disagree is by deciding nothing changed when something had.
    #
    # WITHOUT the library there are no sellfile verdicts at all: the app
    # announces no capability, SFC sends a compiled .hsf, and this app reads
    # only the .sfc recipe document. cargo still needs the resource to EXIST
    # to link, so a tree that cannot build one gets an EMPTY stand-in - and
    # `lib_path` treats zero bytes as "not a library", so a stand-in can never
    # shadow a real build.
    $stagedSfcEngine = Join-Path $resourceDir "sfc_engine.dll"
    $sfcWasm = Join-Path $root "SellfileCreator\wasm"
    $builtSfcEngine = Join-Path $sfcWasm "target\x86_64-pc-windows-msvc\release\sfc_engine.dll"
    New-Item -ItemType Directory -Force -Path $resourceDir | Out-Null
    if (Test-Path (Join-Path $sfcWasm "Cargo.toml")) {
        & cargo build --release --manifest-path (Join-Path $sfcWasm "Cargo.toml") --target x86_64-pc-windows-msvc -p sfc_engine 2>&1 | Out-Null
        if ($LASTEXITCODE -ne 0) {
            # Never block the dev server: an unbuildable library costs sellfile
            # verdicts, not the app.
            Write-Warning "dev-bridge: sfc_engine build failed - sellfile verdicts stay OFF until it builds"
        }
    }
    if (Test-Path $builtSfcEngine) {
        # Copied only when the file actually CHANGED. An unconditional copy
        # bumps the resource's mtime every run, and tauri's build script
        # watches it - so a no-op dev start would relink the whole app for an
        # identical file.
        #
        # Size + write time, not a hash: Get-FileHash lives in
        # Microsoft.PowerShell.Utility, and in a session whose PSModulePath the
        # launching tool has rewritten that module does not auto-load - the
        # cmdlet is then simply "not recognized" and the outer catch turns a
        # staging step into a scary warning. These two
        # properties are intrinsic to the file object, need no module, and a
        # build that changed the DLL moves at least one of them.
        $built = Get-Item $builtSfcEngine
        $stagedNow = if (Test-Path $stagedSfcEngine) { Get-Item $stagedSfcEngine } else { $null }
        $stageIsStale = $null -eq $stagedNow -or
            $built.Length -ne $stagedNow.Length -or
            $built.LastWriteTimeUtc -ne $stagedNow.LastWriteTimeUtc
        if ($stageIsStale) {
            # A RUNNING app holds this file open, and Windows refuses the
            # overwrite ("used by another process"). That is not worth failing
            # the dev start over - the next run, with the app closed, stages
            # it - but it must be said out loud, or the developer debugs a
            # library that never changed.
            try {
                Copy-Item $builtSfcEngine $stagedSfcEngine -Force -ErrorAction Stop
                Write-Host "dev-bridge: staged sfc_engine.dll" -ForegroundColor DarkGray
            }
            catch {
                Write-Warning "dev-bridge: could not stage sfc_engine.dll (is the app still running?) - it keeps the previously staged one"
            }
        }
    }
    elseif (-not (Test-Path $stagedSfcEngine)) {
        New-Item -ItemType File -Path $stagedSfcEngine | Out-Null
        Write-Warning "dev-bridge: no sfc_engine.dll - sellfile verdicts are OFF (is the SellfileCreator submodule checked out?)"
    }

    function Find-GameBuild {
        $apps = Join-Path $env:LOCALAPPDATA "PlariumPlay\StandAloneApps"
        if (-not (Test-Path $apps)) { return $null }
        Get-ChildItem $apps -Directory | ForEach-Object {
            $b = Join-Path $_.FullName "build"
            if (Test-Path (Join-Path $b "Raid.exe")) { return $b }
        } | Select-Object -First 1
    }

    # Whether the built plugin can be synced into the runtime bundle (the inject
    # route). Building + staging never depends on this.
    $syncToBundle = $true
    $build = Find-GameBuild
    if ($build -and (Test-Path (Join-Path $build "winhttp.dll"))) {
        Write-Warning "dev-bridge: game folder has a doorstop (winhttp.dll); run 'npm run game:clean'. Skipping bundle sync."
        $syncToBundle = $false
    }
    $bundle = Join-Path $env:LOCALAPPDATA "ruestmeister\bridge-runtime"
    $pluginsDir = Join-Path $bundle "BepInEx\plugins"
    if (-not (Test-Path (Join-Path $bundle "BepInEx\core"))) {
        Write-Warning "dev-bridge: runtime bundle missing at $bundle (click Start game in the app once). Skipping bundle sync."
        $syncToBundle = $false
    }
    if (-not $syncToBundle -and -not $resourcesMissing) { exit 0 }

    # Only stop/build/sync when a bridge source is newer than our last successful
    # build+sync — otherwise a running, already-current game is left untouched.
    $syncedPlugin = Join-Path $pluginsDir "ruestmeister_GameBridge.dll"
    $marker = Join-Path $bundle ".dev-bridge-built"
    $srcRoots = @(
        @{ Path = (Join-Path $root "gamebridge");             Include = @("*.cs", "*.csproj") },
        @{ Path = (Join-Path $root "clrhost-loader");         Include = @("*.cs", "*.csproj") },
        @{ Path = (Join-Path $root "crates\clrhost-payload"); Include = @("*.rs", "*.toml") },
        @{ Path = (Join-Path $root "crates\injector");        Include = @("*.rs", "*.toml") }
    )
    $files = foreach ($r in $srcRoots) {
        if (Test-Path $r.Path) { Get-ChildItem $r.Path -Recurse -File -Include $r.Include -ErrorAction SilentlyContinue }
    }
    # The SSOT itself, plus the step that decides what of it gets embedded.
    $files += Get-Item (Join-Path $root "shared\game-surface.json") -ErrorAction SilentlyContinue
    $files += Get-Item (Join-Path $root "scripts\strip-json-comments.mjs") -ErrorAction SilentlyContinue
    $newest = ($files | Measure-Object -Property LastWriteTimeUtc -Maximum).Maximum
    $lastBuilt = if (Test-Path $marker) { (Get-Item $marker).LastWriteTimeUtc } else { [datetime]::MinValue }

    if (-not $resourcesMissing -and (Test-Path $marker) -and (Test-Path $syncedPlugin) -and $newest -le $lastBuilt) {
        Write-Host "dev-bridge: bridge sources unchanged - leaving the game as-is (no rebuild)" -ForegroundColor DarkGray
        exit 0
    }

    if ($syncToBundle) {
        Write-Host "=== dev-bridge: stopping game (frees locked DLLs) ===" -ForegroundColor Cyan
        foreach ($p in "Raid", "PlariumPlay", "PlariumPlay.NetHost") {
            Get-Process $p -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
        }
        Start-Sleep -Seconds 1
    }

    Write-Host "=== dev-bridge: building bridge (plugin + loader + payload) ===" -ForegroundColor Cyan
    # The BepInEx half of gamebridge/refs comes out of the vendored zip.
    Restore-BepinexRefs $root
    Push-Location $root
    try {
        & dotnet build gamebridge\ruestmeister_GameBridge.csproj -c Release --nologo | Out-Null
        if ($LASTEXITCODE -ne 0) { throw "plugin build failed" }
        # ExtraDefineConstants=RUESTMEISTER_TRACE keeps the shim's %TEMP% trace in DEV
        # builds only; scripts/release/release-win.ps1 omits it, so shipped builds stay silent.
        & dotnet build clrhost-loader\ruestmeister_Loader.csproj -c Release -o clrhost-loader\out -p:ExtraDefineConstants=RUESTMEISTER_TRACE --nologo | Out-Null
        if ($LASTEXITCODE -ne 0) { throw "loader shim build failed" }
        & cargo build -p clrhost-payload -p injector
        if ($LASTEXITCODE -ne 0) { throw "payload/injector build failed" }
    }
    finally { Pop-Location }

    # Stage the app's bundled resources so cargo can build (tauri.conf.json
    # names each one; the tauri build script fails on any that is missing).
    New-Item -ItemType Directory -Force -Path $resourceDir | Out-Null
    Copy-Item (Join-Path $root "gamebridge\bin\Release\net6.0\ruestmeister_GameBridge.dll") `
        (Join-Path $resourceDir "ruestmeister_GameBridge.dll") -Force
    Copy-Item (Join-Path $root "clrhost-loader\out\ruestmeister_Loader.dll") `
        (Join-Path $resourceDir "ruestmeister_Loader.dll") -Force
    # Where cargo put the payload: CARGO_TARGET_DIR, then a local (untracked)
    # .cargo/config.toml if a developer added one, then cargo's default of
    # <root>\target — which is the normal case.
    $targetDir = if ($env:CARGO_TARGET_DIR) { (Resolve-Path $env:CARGO_TARGET_DIR).Path } else {
        $m = $null
        $cargoConfig = Join-Path $root ".cargo\config.toml"
        if (Test-Path $cargoConfig) { $m = Select-String -Path $cargoConfig -Pattern 'target-dir\s*=\s*"(.+?)"' }
        if ($m) {
            $value = $m.Matches[0].Groups[1].Value
            if ([System.IO.Path]::IsPathRooted($value)) { $value } else { [System.IO.Path]::GetFullPath((Join-Path $root $value)) }
        } else { Join-Path $root "target" }
    }
    Copy-Item (Join-Path $targetDir "debug\ruestmeister_Payload.dll") `
        (Join-Path $resourceDir "ruestmeister_Payload.dll") -Force
    Restore-Bepinex $root | Out-Null

    if ($syncToBundle) {
        # Sync the freshly-built plugin into the bundle (never the game folder).
        Copy-Item (Join-Path $root "gamebridge\bin\Release\net6.0\ruestmeister_GameBridge.dll") `
            $syncedPlugin -Force
        # The app's stamp describes the bytes IT deployed; drop it so the app
        # hashes the plugin that is really installed now.
        Remove-BridgeStamp $pluginsDir
        # Stamp the successful build+sync so an unchanged next run is a no-op.
        Set-Content -Path $marker -Value (Get-Date -Format o) -NoNewline
        Write-Host "dev-bridge: latest plugin synced into bundle - press 'Start game' to inject it" -ForegroundColor Green
    }
}
catch {
    Write-Warning "dev-bridge: $($_.Exception.Message) - continuing so the UI still comes up (using the previously-synced plugin)."
    # Empty stand-ins for what was not built, or the app does not compile.
    & node (Join-Path $root "scripts\rust-ready.mjs")
}
exit 0
