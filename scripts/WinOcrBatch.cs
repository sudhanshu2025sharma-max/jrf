using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Windows.Foundation;
using Windows.Graphics.Imaging;
using Windows.Media.Ocr;
using Windows.Storage;
using Windows.Storage.Streams;

class WinOcrBatch
{
    static T Wait<T>(IAsyncOperation<T> op)
    {
        var ev = new ManualResetEventSlim(false);
        op.Completed = (info, status) => ev.Set();
        ev.Wait();
        return op.GetResults();
    }

    static string ReconstructLines(OcrResult res)
    {
        var words = new List<OcrWord>();
        foreach (var line in res.Lines)
        {
            foreach (var w in line.Words)
            {
                words.Add(w);
            }
        }
        if (words.Count == 0) return "";

        // Sort words top-to-bottom by center Y, then left-to-right by X
        var sorted = words.OrderBy(w => w.BoundingRect.Y + w.BoundingRect.Height * 0.5).ThenBy(w => w.BoundingRect.X).ToList();
        var rows = new List<List<OcrWord>>();
        var rowY = new List<double>();
        var rowH = new List<double>();

        foreach (var w in sorted)
        {
            double cy = w.BoundingRect.Y + w.BoundingRect.Height * 0.5;
            bool placed = false;
            for (int i = rows.Count - 1; i >= Math.Max(0, rows.Count - 5); i--)
            {
                double tol = Math.Max(8.0, rowH[i] * 0.6);
                if (Math.Abs(cy - rowY[i]) <= tol)
                {
                    rows[i].Add(w);
                    int n = rows[i].Count;
                    rowY[i] = (rowY[i] * (n - 1) + cy) / n;
                    rowH[i] = Math.Max(rowH[i], w.BoundingRect.Height);
                    placed = true;
                    break;
                }
            }
            if (!placed)
            {
                rows.Add(new List<OcrWord> { w });
                rowY.Add(cy);
                rowH.Add(w.BoundingRect.Height);
            }
        }

        // Order rows by Y and words inside each row by X
        var orderedRows = rows.Select((r, idx) => new { Row = r, Y = rowY[idx] }).OrderBy(x => x.Y);
        var sb = new StringBuilder();
        foreach (var item in orderedRows)
        {
            var lineText = string.Join(" ", item.Row.OrderBy(w => w.BoundingRect.X).Select(w => w.Text));
            sb.AppendLine(lineText);
        }
        return sb.ToString();
    }

    static int Main(string[] args)
    {
        if (args.Length < 1)
        {
            Console.Error.WriteLine("Usage: WinOcrBatch.exe <manifest_file> [threads]");
            return 1;
        }
        string manifestPath = args[0];
        int threads = args.Length >= 2 ? int.Parse(args[1]) : Math.Max(2, Environment.ProcessorCount);

        var pairs = File.ReadAllLines(manifestPath, Encoding.UTF8)
            .Where(l => !string.IsNullOrWhiteSpace(l))
            .Select(l => l.Split('\t'))
            .Where(p => p.Length == 2)
            .ToArray();

        int done = 0;
        int errs = 0;
        var opts = new ParallelOptions { MaxDegreeOfParallelism = threads };

        Parallel.ForEach(pairs, opts, pair =>
        {
            string imgPath = pair[0];
            string outPath = pair[1];
            try
            {
                if (File.Exists(outPath) && new FileInfo(outPath).Length > 0)
                {
                    int c = System.Threading.Interlocked.Increment(ref done);
                    if (c % 200 == 0) Console.WriteLine("OCR progress: " + c + "/" + pairs.Length);
                    return;
                }
                var engine = OcrEngine.TryCreateFromUserProfileLanguages();
                var file = Wait(StorageFile.GetFileFromPathAsync(Path.GetFullPath(imgPath)));
                using (var stream = Wait(file.OpenAsync(FileAccessMode.Read)))
                {
                    var decoder = Wait(BitmapDecoder.CreateAsync(stream));
                    var bitmap = Wait(decoder.GetSoftwareBitmapAsync());
                    var res = Wait(engine.RecognizeAsync(bitmap));
                    string txt = ReconstructLines(res);
                    Directory.CreateDirectory(Path.GetDirectoryName(outPath));
                    File.WriteAllText(outPath, txt, Encoding.UTF8);
                }
            }
            catch (Exception ex)
            {
                System.Threading.Interlocked.Increment(ref errs);
                Console.Error.WriteLine("ERR " + imgPath + ": " + ex.Message);
            }
            int cur = System.Threading.Interlocked.Increment(ref done);
            if (cur % 200 == 0 || cur == pairs.Length)
            {
                Console.WriteLine("OCR progress: " + cur + "/" + pairs.Length + " (errs=" + errs + ")");
            }
        });

        Console.WriteLine("OCR COMPLETE: " + done + "/" + pairs.Length + " (errs=" + errs + ")");
        return errs > 0 ? 2 : 0;
    }
}
