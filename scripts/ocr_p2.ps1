param(
    [string]$ManifestPath = "raw_cache\p2_ocr_manifest.txt",
    [int]$Threads = 8
)

$ErrorActionPreference = "Stop"
$lines = @(Get-Content -Path $ManifestPath -Encoding UTF8 | Where-Object { $_ -match "`t" })
$total = $lines.Count
if ($total -eq 0) { exit 0 }

$iss = [System.Management.Automation.Runspaces.InitialSessionState]::CreateDefault()
$pool = [RunspaceFactory]::CreateRunspacePool(1, $Threads, $iss, $Host)
$pool.Open()

$scriptBlock = {
    param($Batch)
    Add-Type -AssemblyName System.Runtime.WindowsRuntime
    Add-Type -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Text;

public static class OcrLineBuilder {
    struct W {
        public double X, R, CY, H;
        public string Text;
    }
    public static string Build(double[] xs, double[] ws, double[] ys, double[] hs, string[] texts) {
        int n = texts.Length;
        if (n == 0) return "";
        var arr = new W[n];
        for (int i = 0; i < n; i++) {
            arr[i] = new W { X = xs[i], R = xs[i] + ws[i], CY = ys[i] + hs[i] * 0.5, H = hs[i], Text = texts[i] };
        }
        Array.Sort(arr, (a, b) => {
            int c = a.CY.CompareTo(b.CY);
            return c != 0 ? c : a.X.CompareTo(b.X);
        });
        var rows = new List<List<W>>();
        var rowY = new List<double>();
        var rowH = new List<double>();
        for (int i = 0; i < n; i++) {
            var w = arr[i];
            bool placed = false;
            for (int r = rows.Count - 1; r >= Math.Max(0, rows.Count - 5); r--) {
                double tol = Math.Max(8.0, rowH[r] * 0.6);
                if (Math.Abs(w.CY - rowY[r]) <= tol) {
                    var lst = rows[r];
                    lst.Add(w);
                    int cnt = lst.Count;
                    rowY[r] = (rowY[r] * (cnt - 1) + w.CY) / cnt;
                    if (w.H > rowH[r]) rowH[r] = w.H;
                    placed = true;
                    break;
                }
            }
            if (!placed) {
                rows.Add(new List<W> { w });
                rowY.Add(w.CY);
                rowH.Add(w.H);
            }
        }
        var order = new int[rows.Count];
        for (int i = 0; i < order.Length; i++) order[i] = i;
        Array.Sort(order, (a, b) => rowY[a].CompareTo(rowY[b]));
        var sb = new StringBuilder();
        foreach (int rIdx in order) {
            var rw = rows[rIdx];
            rw.Sort((a, b) => a.X.CompareTo(b.X));
            for (int k = 0; k < rw.Count; k++) {
                if (k > 0) {
                    double gap = rw[k].X - rw[k - 1].R;
                    sb.Append(gap > 45.0 ? '\t' : ' ');
                }
                sb.Append(rw[k].Text);
            }
            sb.AppendLine();
        }
        return sb.ToString();
    }
}
"@ -ErrorAction SilentlyContinue

    [Windows.Storage.StorageFile,Windows.Storage,ContentType=WindowsRuntime] | Out-Null
    [Windows.Graphics.Imaging.BitmapDecoder,Windows.Graphics.Imaging,ContentType=WindowsRuntime] | Out-Null
    [Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime] | Out-Null
    $asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
        $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
    })[0]

    Function Await($WinRtTask, $ResultType) {
        $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
        $netTask = $asTask.Invoke($null, @($WinRtTask))
        $netTask.Wait(-1) | Out-Null
        $netTask.Result
    }

    $ocr = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
    $ok = 0; $err = 0

    foreach ($entry in $Batch) {
        $parts = $entry -split "`t", 2
        $imgPath = $parts[0]
        $txtPath = $parts[1]
        if ((Test-Path $txtPath) -and ((Get-Item $txtPath).Length -gt 0)) { $ok++; continue }
        try {
            $file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($imgPath)) ([Windows.Storage.StorageFile])
            $stream = Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
            $decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
            $bitmap = Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
            $res = Await ($ocr.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])

            $xs = New-Object System.Collections.Generic.List[double]
            $ws = New-Object System.Collections.Generic.List[double]
            $ys = New-Object System.Collections.Generic.List[double]
            $hs = New-Object System.Collections.Generic.List[double]
            $ts = New-Object System.Collections.Generic.List[string]
            foreach ($l in $res.Lines) {
                foreach ($w in $l.Words) {
                    $b = $w.BoundingRect
                    $xs.Add($b.X); $ws.Add($b.Width); $ys.Add($b.Y); $hs.Add($b.Height); $ts.Add($w.Text)
                }
            }
            $outText = [OcrLineBuilder]::Build($xs.ToArray(), $ws.ToArray(), $ys.ToArray(), $hs.ToArray(), $ts.ToArray())
            [System.IO.Directory]::CreateDirectory([System.IO.Path]::GetDirectoryName($txtPath)) | Out-Null
            [System.IO.File]::WriteAllText($txtPath, $outText, [System.Text.Encoding]::UTF8)
            $stream.Dispose()
            $bitmap.Dispose()
            $ok++
        } catch {
            $err++
        }
    }
    return "$ok,$err"
}

$chunkSize = [Math]::Ceiling($total / $Threads)
$jobs = @()
for ($t = 0; $t -lt $Threads; $t++) {
    $start = $t * $chunkSize
    if ($start -ge $total) { break }
    $end = [Math]::Min($total - 1, $start + $chunkSize - 1)
    $chunk = $lines[$start..$end]
    $ps = [PowerShell]::Create()
    $ps.RunspacePool = $pool
    [void]$ps.AddScript($scriptBlock).AddArgument($chunk)
    $jobs += [PSCustomObject]@{ Pipe = $ps; Async = $ps.BeginInvoke(); Id = $t }
}

foreach ($j in $jobs) {
    $res = $j.Pipe.EndInvoke($j.Async)
    $j.Pipe.Dispose()
}
$pool.Close()
$pool.Dispose()
