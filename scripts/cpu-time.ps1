# Runs one command and reports the CPU time its process consumed — the
# number to compare when the machine is busy and wall clock measures the
# neighbours (docs/reference/optimizer-performance.md, "Measuring on a busy machine").
#
#   pwsh scripts/cpu-time.ps1 <exe> [args...]
#
# Output of the command is passed through; the last line is
#   cpu <user+kernel seconds> · user <s> · kernel <s> · wall <s>
param([Parameter(Mandatory, Position = 0)][string]$Exe,
      [Parameter(ValueFromRemainingArguments)][string[]]$Rest)

$psi = [System.Diagnostics.ProcessStartInfo]::new((Resolve-Path $Exe).Path)
foreach ($a in $Rest) { $psi.ArgumentList.Add($a) }
$psi.UseShellExecute = $false
$wall = [System.Diagnostics.Stopwatch]::StartNew()
$p = [System.Diagnostics.Process]::Start($psi)
$p.WaitForExit()
$wall.Stop()
"cpu {0:N2}s · user {1:N2}s · kernel {2:N2}s · wall {3:N2}s" -f `
    $p.TotalProcessorTime.TotalSeconds, $p.UserProcessorTime.TotalSeconds, `
    $p.PrivilegedProcessorTime.TotalSeconds, $wall.Elapsed.TotalSeconds
exit $p.ExitCode
