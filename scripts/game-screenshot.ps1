<#
.SYNOPSIS
    Screenshot the running game window — the visual half of a live probe.

.DESCRIPTION
    The bridge tells us what the UI graph CONTAINS; this shows what the player
    actually sees. Reach for it whenever a probe result and the expected screen
    might disagree: a stuck BlockingView, an ad/offer overlay, a message box the
    view probe reports only as "MessageBox", or a dialog that opened empty.

    The game window is often parked off-screen (Plarium Play launches it at
    ~-16000,-16000) or minimized, and a D3D swap chain does not always answer
    PrintWindow — so capture restores + foregrounds the window, tries
    PrintWindow(PW_RENDERFULLCONTENT), and falls back to a screen copy when the
    returned frame is blank. Prints the PNG path.

.PARAMETER Path
    Output file. Defaults to a timestamped PNG in TEMP.

.PARAMETER Process
    Process name to capture (default Raid).

.PARAMETER NoRestore
    Skip the restore/foreground step (only useful if the window is already
    visible and you must not steal focus).

.EXAMPLE
    pwsh scripts/game-screenshot.ps1
    pwsh scripts/game-screenshot.ps1 -Path shot.png
#>
[CmdletBinding()]
param(
    [string]$Path,
    [string]$Process = "Raid",
    [switch]$NoRestore
)
$ErrorActionPreference = "Stop"

if (-not $Path) {
    $Path = Join-Path $env:TEMP ("game-{0}.png" -f (Get-Date -Format "yyyyMMdd-HHmmss"))
}

Add-Type -AssemblyName System.Drawing
# An explicit -ReferencedAssemblies list REPLACES the defaults, so every
# assembly the snippet touches has to be named — including the GDI+ private
# assembly that backs Bitmap on .NET 10.
$refs = @('System.Collections', 'netstandard', 'System.Drawing.Common', 'System.Drawing.Primitives') +
        ([System.Drawing.Bitmap].Assembly.Location) +
        ([System.AppDomain]::CurrentDomain.GetAssemblies() |
            Where-Object { $_.GetName().Name -like 'System.Private.Windows*' -and $_.Location } |
            ForEach-Object { $_.Location })
Add-Type -ReferencedAssemblies $refs -TypeDefinition @'
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

public static class RuestmeisterCapture
{
    [StructLayout(LayoutKind.Sequential)] private struct RECT { public int Left, Top, Right, Bottom; }
    [DllImport("user32.dll")] private static extern bool GetWindowRect(IntPtr h, out RECT r);
    [DllImport("user32.dll")] private static extern bool GetClientRect(IntPtr h, out RECT r);
    [DllImport("user32.dll")] private static extern bool PrintWindow(IntPtr h, IntPtr hdc, uint flags);
    [DllImport("user32.dll")] private static extern bool ShowWindow(IntPtr h, int cmd);
    [DllImport("user32.dll")] private static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] private static extern bool SetWindowPos(
        IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
    [DllImport("user32.dll")] private static extern bool EnumWindows(EnumProc cb, IntPtr param);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetWindowTextW(IntPtr h, System.Text.StringBuilder s, int max);

    [DllImport("user32.dll")] private static extern bool SetProcessDpiAwarenessContext(IntPtr ctx);

    /// <summary>Per-monitor DPI awareness for THIS process. Without it a
    /// scaled display (175% here) reports every window rect shrunk by the
    /// scale, and PrintWindow fills only the top-left of the real window.
    /// Call before any rect is read.</summary>
    public static void DpiAware() { SetProcessDpiAwarenessContext(new IntPtr(-4)); }

    private delegate bool EnumProc(IntPtr h, IntPtr param);

    /// <summary>Every visible top-level window of a process, as
    /// "handle|width|height|title" — the game has several (splash, IME,
    /// helper), and MainWindowHandle is not reliably the rendered one.</summary>
    public static string[] Windows(uint pid)
    {
        var found = new System.Collections.Generic.List<string>();
        EnumWindows((h, p) =>
        {
            uint owner;
            GetWindowThreadProcessId(h, out owner);
            if (owner != pid || !IsWindowVisible(h)) return true;
            RECT r;
            if (!GetWindowRect(h, out r)) return true;
            var sb = new System.Text.StringBuilder(256);
            GetWindowTextW(h, sb, sb.Capacity);
            found.Add(h.ToInt64() + "|" + (r.Right - r.Left) + "|" + (r.Bottom - r.Top) + "|" + sb);
            return true;
        }, IntPtr.Zero);
        return found.ToArray();
    }

    private const int SW_RESTORE = 9;
    private const uint PW_RENDERFULLCONTENT = 2;
    private const uint SWP_NOSIZE = 0x0001, SWP_NOZORDER = 0x0004, SWP_SHOWWINDOW = 0x0040;

    /// <summary>Restores, un-parks and foregrounds the window. Call, wait a
    /// beat for the client to redraw, then Capture.</summary>
    public static void Present(IntPtr h)
    {
        ShowWindow(h, SW_RESTORE);
        RECT probe;
        GetWindowRect(h, out probe);
        // Plarium Play parks the window far off-screen; drag it back so the
        // screen-copy fallback has real pixels to read.
        if (probe.Left < -10000 || probe.Top < -10000)
            SetWindowPos(h, IntPtr.Zero, 0, 0, 0, 0, SWP_NOSIZE | SWP_NOZORDER | SWP_SHOWWINDOW);
        SetForegroundWindow(h);
    }

    public static string Capture(IntPtr h, string path)
    {
        RECT w;
        if (!GetWindowRect(h, out w)) throw new Exception("GetWindowRect failed");
        int width = w.Right - w.Left, height = w.Bottom - w.Top;
        if (width <= 0 || height <= 0) throw new Exception("window has no visible area");

        using (var bmp = new Bitmap(width, height, PixelFormat.Format32bppArgb))
        {
            bool blank;
            using (var g = Graphics.FromImage(bmp))
            {
                IntPtr hdc = g.GetHdc();
                bool ok = PrintWindow(h, hdc, PW_RENDERFULLCONTENT);
                g.ReleaseHdc(hdc);
                blank = !ok || IsBlank(bmp);
            }
            if (blank)
            {
                using (var g = Graphics.FromImage(bmp))
                    g.CopyFromScreen(w.Left, w.Top, 0, 0, bmp.Size, CopyPixelOperation.SourceCopy);
            }
            bmp.Save(path, ImageFormat.Png);
        }
        return path;
    }

    // PrintWindow can report success and still hand back an all-black frame for
    // some swap chains — sample a few points rather than trusting the return.
    private static bool IsBlank(Bitmap b)
    {
        int[,] pts = { { 4, 4 }, { b.Width / 2, b.Height / 2 }, { b.Width - 5, b.Height - 5 },
                       { b.Width / 4, b.Height / 3 } };
        for (int i = 0; i < pts.GetLength(0); i++)
        {
            Color p = b.GetPixel(pts[i, 0], pts[i, 1]);
            if (p.R != 0 || p.G != 0 || p.B != 0) return false;
        }
        return true;
    }
}
'@

[RuestmeisterCapture]::DpiAware()

# Threads.Count skips an exited process that a foreign handle keeps listed
# under its old name — it has no windows to capture.
$proc = Get-Process $Process -ErrorAction SilentlyContinue |
    Where-Object { $_.Threads.Count -gt 0 } | Select-Object -First 1
if (-not $proc) { throw "no '$Process' process found (is the game running?)" }

# Pick the LARGEST visible top-level window of the process: the game has helper
# windows (IME, splash, hidden message-only) and MainWindowHandle is not
# reliably the rendered one.
$candidates = [RuestmeisterCapture]::Windows([uint32]$proc.Id) | ForEach-Object {
    $f = $_ -split '\|', 4
    [pscustomobject]@{
        Handle = [IntPtr][int64]$f[0]; Width = [int]$f[1]; Height = [int]$f[2]
        Title = $f[3]; Area = [int]$f[1] * [int]$f[2]
    }
} | Sort-Object Area -Descending

if (-not $candidates) { throw "'$Process' has no visible top-level window" }
# The inject flow gives the process a BepInEx CONSOLE window titled
# "BepInEx … - Raid" that can out-size the game — prefer the window whose
# title STARTS with the process name (the client is "Raid: Shadow Legends";
# the console leads with "BepInEx"), largest as fallback.
$win = $candidates | Where-Object { $_.Title -like "$Process*" } | Select-Object -First 1
if (-not $win) { $win = $candidates[0] }
Write-Verbose ("windows: " + (($candidates | ForEach-Object { "$($_.Title) $($_.Width)x$($_.Height)" }) -join "; "))

if (-not $NoRestore) {
    [RuestmeisterCapture]::Present($win.Handle)
    Start-Sleep -Milliseconds 1200
}

Write-Output ([RuestmeisterCapture]::Capture($win.Handle, $Path))
