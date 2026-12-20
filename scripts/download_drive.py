import os
import sys
from concurrent.futures import ThreadPoolExecutor, as_completed
import gdown

MANIFEST = os.path.join("raw_samples", "drive_manifest.txt")
OUT_ROOT = "raw_data"


def parse_manifest():
    items = []
    section = None
    with open(MANIFEST, "r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            if line == "=== PAPER 1 ===":
                section = "paper1"
                continue
            if line == "=== PAPER 2 ===":
                section = "paper2"
                continue
            fid, rel_path = line.split("\t", 1)
            items.append((section, fid, rel_path))
    return items


def download_one(item):
    section, fid, rel_path = item
    dest = os.path.join(OUT_ROOT, section, rel_path)
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    if os.path.exists(dest) and os.path.getsize(dest) > 1024:
        return ("skip", dest)
    try:
        out = gdown.download(id=fid, output=dest, quiet=True)
        if out and os.path.exists(dest) and os.path.getsize(dest) > 1024:
            return ("ok", dest)
        return ("fail", f"{fid} -> {dest}")
    except Exception as e:
        return ("err", f"{fid} -> {dest}: {e}")


def main():
    items = parse_manifest()
    print(f"Total files to download: {len(items)}", flush=True)
    ok = skip = fail = 0
    with ThreadPoolExecutor(max_workers=6) as ex:
        futs = [ex.submit(download_one, it) for it in items]
        for i, fut in enumerate(as_completed(futs), 1):
            status, msg = fut.result()
            if status == "ok":
                ok += 1
            elif status == "skip":
                skip += 1
            else:
                fail += 1
                print(f"[FAIL] {msg}", flush=True)
            if i % 20 == 0 or i == len(items):
                print(f"Progress: {i}/{len(items)} (ok={ok}, skip={skip}, fail={fail})", flush=True)
    print(f"Done: ok={ok}, skip={skip}, fail={fail}", flush=True)
    if fail > 0:
        sys.exit(1)


if __name__ == "__main__":
    main()
