# The files under src-tauri/resources/ the app bundles, as tauri.conf.json
# names them - the ONE list. Dot-sourced by dev-bridge.ps1 and
# release/release-win.ps1, so neither keeps a copy that can fall behind.
function Get-StagedResourceNames([string]$repoRoot) {
    $conf = Get-Content (Join-Path $repoRoot "src-tauri\tauri.conf.json") -Raw | ConvertFrom-Json
    $conf.bundle.resources.PSObject.Properties.Name |
        Where-Object { $_ -like 'resources/*' } |
        ForEach-Object { Split-Path $_ -Leaf }
}
