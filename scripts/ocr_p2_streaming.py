import glob
import os
import re
import shutil
import subprocess
import sys
from concurrent.futures import ProcessPoolExecutor
import fitz

TMP_PNG_DIR = os.path.join("raw_cache", "tmp_png")
OCR_DIR = os.path.join("raw_cache", "p2_ocr")
BATCH_MANIFEST = os.path.join("raw_cache", "batch_manifest.txt")


def slugify(p: str) -> str:
    return re.sub(r"[^a-zA-Z0-9]+", "_", p).strip("_")


def render_one_pdf(pdf_path: str):
    rel = os.path.relpath(pdf_path, os.path.join("raw_data", "paper2"))
    slug = slugify(os.path.splitext(rel)[0])
    txt_dir = os.path.join(OCR_DIR, slug)
    os.makedirs(txt_dir, exist_ok=True)

    doc = fitz.open(pdf_path)
    n_pages = len(doc)
    # Skip rendering if all pages already OCR'd
    all_done = all(
        os.path.exists(os.path.join(txt_dir, f"p{i+1:04d}.txt"))
        and os.path.getsize(os.path.join(txt_dir, f"p{i+1:04d}.txt")) > 0
        for i in range(n_pages)
    )
    if all_done:
        return slug, n_pages, []

    img_dir = os.path.join(TMP_PNG_DIR, slug)
    os.makedirs(img_dir, exist_ok=True)
    mat = fitz.Matrix(125 / 72.0, 125 / 72.0)
    pairs = []
    for i, page in enumerate(doc):
        txt_path = os.path.abspath(os.path.join(txt_dir, f"p{i+1:04d}.txt"))
        if os.path.exists(txt_path) and os.path.getsize(txt_path) > 0:
            continue
        img_path = os.path.abspath(os.path.join(img_dir, f"p{i+1:04d}.png"))
        pix = page.get_pixmap(matrix=mat, colorspace=fitz.csGRAY, alpha=False)
        pix.save(img_path)
        pairs.append((img_path, txt_path))
    return slug, n_pages, pairs


def main():
    os.makedirs(OCR_DIR, exist_ok=True)
    pdfs = sorted(glob.glob(os.path.join("raw_data", "paper2", "**", "*.pdf"), recursive=True))
    print(f"Streaming OCR for {len(pdfs)} Paper 2 PDFs (batch size=6)...", flush=True)

    batch_size = 6
    total_pages_ocr = 0
    for start in range(0, len(pdfs), batch_size):
        batch = pdfs[start : start + batch_size]
        shutil.rmtree(TMP_PNG_DIR, ignore_errors=True)
        os.makedirs(TMP_PNG_DIR, exist_ok=True)

        pairs = []
        with ProcessPoolExecutor(max_workers=6) as ex:
            for slug, n_pages, p_list in ex.map(render_one_pdf, batch):
                pairs.extend(p_list)

        if pairs:
            with open(BATCH_MANIFEST, "w", encoding="utf-8") as mf:
                for img_p, txt_p in pairs:
                    mf.write(f"{img_p}\t{txt_p}\n")
            res = subprocess.run(
                [
                    "powershell", "-NoProfile", "-ExecutionPolicy", "Bypass",
                    "-File", os.path.join("scripts", "ocr_p2.ps1"),
                    "-ManifestPath", BATCH_MANIFEST,
                    "-Threads", "8",
                ],
                capture_output=True,
                text=True,
            )
            if res.returncode != 0:
                print("OCR stderr:", res.stderr, flush=True)
                sys.exit(res.returncode)
            total_pages_ocr += len(pairs)

        shutil.rmtree(TMP_PNG_DIR, ignore_errors=True)
        done_pdfs = min(start + batch_size, len(pdfs))
        print(f"Batch {done_pdfs}/{len(pdfs)} PDFs complete (newly OCR'd pages: {total_pages_ocr})", flush=True)

    print("All 72 Paper 2 PDFs OCR complete!", flush=True)


if __name__ == "__main__":
    main()
