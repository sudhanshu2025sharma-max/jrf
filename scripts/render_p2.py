import glob
import os
import re
from concurrent.futures import ProcessPoolExecutor, as_completed
import fitz

CACHE_DIR = os.path.join("raw_cache", "p2_pages")
OCR_DIR = os.path.join("raw_cache", "p2_ocr")
MANIFEST = os.path.join("raw_cache", "p2_ocr_manifest.txt")


def slugify(p: str) -> str:
    return re.sub(r"[^a-zA-Z0-9]+", "_", p).strip("_")


def render_pdf(pdf_path: str):
    rel = os.path.relpath(pdf_path, os.path.join("raw_data", "paper2"))
    slug = slugify(os.path.splitext(rel)[0])
    img_dir = os.path.join(CACHE_DIR, slug)
    txt_dir = os.path.join(OCR_DIR, slug)
    os.makedirs(img_dir, exist_ok=True)
    os.makedirs(txt_dir, exist_ok=True)

    doc = fitz.open(pdf_path)
    pairs = []
    mat = fitz.Matrix(150 / 72.0, 150 / 72.0)
    for i, page in enumerate(doc):
        img_path = os.path.abspath(os.path.join(img_dir, f"p{i+1:04d}.png"))
        txt_path = os.path.abspath(os.path.join(txt_dir, f"p{i+1:04d}.txt"))
        if not (os.path.exists(img_path) and os.path.getsize(img_path) > 500):
            pix = page.get_pixmap(matrix=mat, colorspace=fitz.csGRAY, alpha=False)
            pix.save(img_path)
        pairs.append((img_path, txt_path))
    return slug, len(doc), pairs


def main():
    os.makedirs("raw_cache", exist_ok=True)
    pdfs = sorted(glob.glob(os.path.join("raw_data", "paper2", "**", "*.pdf"), recursive=True))
    print(f"Rendering {len(pdfs)} Paper 2 PDFs...", flush=True)
    all_pairs = []
    workers = max(2, min(8, os.cpu_count() or 4))
    with ProcessPoolExecutor(max_workers=workers) as ex:
        futs = [ex.submit(render_pdf, p) for p in pdfs]
        for idx, fut in enumerate(as_completed(futs), 1):
            slug, pages, pairs = fut.result()
            all_pairs.extend(pairs)
            if idx % 12 == 0 or idx == len(pdfs):
                print(f"Rendered {idx}/{len(pdfs)} PDFs ({len(all_pairs)} pages)", flush=True)

    all_pairs.sort()
    with open(MANIFEST, "w", encoding="utf-8") as mf:
        for img_p, txt_p in all_pairs:
            mf.write(f"{img_p}\t{txt_p}\n")
    print(f"Wrote manifest with {len(all_pairs)} pages -> {MANIFEST}", flush=True)


if __name__ == "__main__":
    main()
