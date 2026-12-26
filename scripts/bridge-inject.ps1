<#
.SYNOPSIS
    Dev inject flow - brings the in-game bridge up WITHOUT touching the game
    folder. Builds the plugin + injection payloads, syncs them into our own
    runtime bundle, launches a stock Raid, and injects. This is the normal way
    to run for development; nothing is copied into the Plarium/Raid folders.

.DESCRIPTION
    1. build the managed plugin + loader shim (net6.0) and the native payloads
       (cargo, debug);
    2. sync the plugin into %LOCALAPPDATA%\ruestmeister\bridge-runtime (the bundle);
    3. cold-start a stock game and inject the CLR-host payload once its window is
       up (il2cpp ready).

    Refuses to run if the game folder still has a doorstop (winhttp.dll) - run
    `npm run game:clean` first, so the two loaders can't fight.

.PARAMETER NoMinimize
    Leave the game window in the foreground. By default it is minimized once the
    bridge answers — the client only has to run, not to be watched, and a
    foregrounded 3D client wastes GPU/CPU through a long session.

.EXAMPLE
    npm run bridge:inject
#>
[CmdletBinding()]
param(
    [switch]$NoMinimize
)
$ErrorActionPreference = "Stop"
$root = Split-Path $PSScriptRoot -Parent

. "$PSScriptRoot\bridge-port.ps1"
$bridgePort = Resolve-BridgePort
# The payload reads this to tell the plugin which port to listen on; writing it
# every run stops a stale file from a previous port pointing the plugin
# somewhere this run is not listening.
Set-Content -Path (Join-Path $env:TEMP "ruestmeister-port.txt") -Value $bridgePort -NoNewline
Write-Host "bridge port: $bridgePort" -ForegroundColor DarkGray

function Resolve-TargetDir {
    $t = Join-Path $root "target"
    $cfg = Join-Path $root ".cargo\config.toml"
    if (Test-Path $cfg) {
        $m = Select-String -Path $cfg -Pattern 'target-dir\s*=\s*"(.+?)"'
        if ($m) { $t = $m.Matches[0].Groups[1].Value }
    }
    return $t
}
function Find-GameBuild {
    $apps = Join-Path $env:LOCALAPPDATA "PlariumPlay\StandAloneApps"
    Get-ChildItem $apps -Directory | ForEach-Object {
        $b = Join-Path $_.FullName "build"
        if (Test-Path (Join-Path $b "Raid.exe")) { return $b }
    } | Select-Object -First 1
}

$build = Find-GameBuild
if (-not $build) { throw "game installation not found" }
if (Test-Path (Join-Path $build "winhttp.dll")) {
    throw "the game folder still has a doorstop (winhttp.dll). Run 'npm run game:clean' first - inject mode must run against a stock game."
}

$bundle = Join-Path $env:LOCALAPPDATA "ruestmeister\bridge-runtime"
if (-not (Test-Path (Join-Path $bundle "BepInEx\core"))) {
    throw "runtime bundle missing at $bundle. Click Start game in the app once - it holds the BepInEx runtime we host."
}

# Stop any running game BEFORE building. A live injected client holds both the
# loader shim (clrhost-loader\out) and the bundle's plugin DLL open, so building
# or syncing over them fails while it runs. Freeing them first makes reinject
# idempotent (the previous run's game no longer blocks the next build).
Write-Host "=== stopping game ===" -ForegroundColor Cyan
foreach ($p in "Raid", "PlariumPlay", "PlariumPlay.NetHost") {
    Get-Process $p -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
}
Start-Sleep -Seconds 2

Write-Host "=== building ===" -ForegroundColor Cyan
# The BepInEx half of gamebridge/refs comes out of the vendored zip;
# update-bepinex.ps1 drops it, so a bump must restage it here.
. "$PSScriptRoot\bepinex.ps1"
Restore-BepinexRefs $root
Push-Location $root
try {
    & dotnet build gamebridge\ruestmeister_GameBridge.csproj -c Release --nologo | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "plugin build failed" }
    # ExtraDefineConstants=RUESTMEISTER_TRACE keeps the shim's %TEMP% trace in DEV builds
    # only; scripts/release/release-win.ps1 omits it, so shipped builds stay silent.
    & dotnet build clrhost-loader\ruestmeister_Loader.csproj -c Release -o clrhost-loader\out -p:ExtraDefineConstants=RUESTMEISTER_TRACE --nologo | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "loader shim build failed" }
    & cargo build -p clrhost-payload -p injector
    if ($LASTEXITCODE -ne 0) { throw "payload/injector build failed" }
}
finally { Pop-Location }

$target = Resolve-TargetDir
$payload = Join-Path $target "debug\ruestmeister_Payload.dll"
$inject = Join-Path $target "debug\inject.exe"
$loaderDir = Join-Path $root "clrhost-loader\out"

# Sync the plugin into the bundle (never the game folder).
Copy-Item (Join-Path $root "gamebridge\bin\Release\net6.0\ruestmeister_GameBridge.dll") `
    (Join-Path $bundle "BepInEx\plugins\ruestmeister_GameBridge.dll") -Force
# The app's stamp describes the bytes IT deployed; these are others now.
Remove-BridgeStamp (Join-Path $bundle "BepInEx\plugins")
Write-Host "plugin synced into bundle"

Write-Host "=== launching stock game + injecting ===" -ForegroundColor Cyan

# Tell the payload where the bundle / loader / game live.
Set-Content "$env:TEMP\ruestmeister-bepinexdir.txt" $bundle -NoNewline
Set-Content "$env:TEMP\ruestmeister-loaderdir.txt" $loaderDir -NoNewline
Set-Content "$env:TEMP\ruestmeister-gamedir.txt" $build -NoNewline
Remove-Item Env:\ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
$t0 = Get-Date
Start-Process (Join-Path $env:LOCALAPPDATA "PlariumPlay\PlariumPlay.exe") -ArgumentList "-gameid=101", "-tray-start"
while (((Get-Date) - $t0).TotalSeconds -lt 160) {
    $p = Get-Process Raid -ErrorAction SilentlyContinue
    if ($p -and $p.MainWindowHandle -ne 0) { break }
    Start-Sleep -Seconds 2
}
$bridgeHeaders = Get-BridgeHeaders
Start-Sleep -Seconds 12
& $inject Raid.exe $payload
for ($i = 0; $i -lt 40; $i++) {
    Start-Sleep -Seconds 2
    try { $r = Invoke-RestMethod "http://localhost:$bridgePort/status" -Headers $bridgeHeaders -TimeoutSec 3 -ErrorAction Stop; Write-Host ("bridge up: logged_in={0} scene={1}" -f $r.logged_in, $r.scene) -ForegroundColor Green; break } catch {}
}

# The bridge answers over HTTP, so the client only needs to run - not to be
# watched. Minimizing frees the GPU/CPU a foregrounded 3D client would burn
# through a long RE session (the game keeps rendering, just cheaply).
if (-not $NoMinimize) {
    # Threads.Count skips an exited Raid that a foreign handle keeps listed.
    $raid = Get-Process Raid -ErrorAction SilentlyContinue |
        Where-Object { $_.Threads.Count -gt 0 -and $_.MainWindowHandle -ne 0 } | Select-Object -First 1
    if ($raid) {
        Add-Type -Name Win -Namespace Native -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
'@ -ErrorAction SilentlyContinue
        # SW_MINIMIZE = 6
        [void][Native.Win]::ShowWindow($raid.MainWindowHandle, 6)
        Write-Host "game window minimized (pass -NoMinimize to keep it up)" -ForegroundColor DarkGray
    }
}
