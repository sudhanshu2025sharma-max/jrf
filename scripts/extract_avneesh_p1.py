import base64
import concurrent.futures
import json
import os
import re
import time
import urllib.request
import fitz

PDF_PATH = r"D:\UGC NET\Avneesh Kumar Objective\Part 1 Information Communication_OCR.pdf"
CACHE_PATH = os.path.join("raw_cache", "avneesh_p1_959.json")
PAGES_CACHE_DIR = os.path.join("raw_cache", "avneesh_p1_pages")

TOPICS_10 = [
    (1, "Data, Information, Knowledge and Wisdom"),
    (2, "Information Life Cycle - Generation, Collection, Storage and Dissemination"),
    (3, "Role of Information in Planning, Management, Socio-economic, Cultural, Educational and Technological Development"),
    (4, "Information Science - Relationship with Other Subjects, Information Society and Knowledge Society"),
    (5, "Communication - Concept, Types, Theories, Models, Channels and Barriers; Trends in Scholarly Communication"),
    (6, "Information Industry - Generators, Providers and Intermediaries"),
    (7, "IPR and Legal Issues - Categories, Conventions, Treaties, Laws"),
    (8, "Plagiarism: Concept and Types"),
    (9, "Right to Information Act (RTI); Information Technology Act"),
    (10, "National Knowledge Commission; National Mission on Libraries"),
]


def load_env():
    if os.path.exists(".env"):
        with open(".env", "r", encoding="utf-8") as f:
            for ln in f:
                s = ln.strip()
                if s and not s.startswith("#") and "=" in s:
                    k, v = s.split("=", 1)
                    os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


def call_gemini_vision(images_b64: list[str], prompt: str, key: str, model: str) -> list[dict]:
    parts = [{"inline_data": {"mime_type": "image/png", "data": b}} for b in images_b64]
    parts.append({"text": prompt})
    payload = {
        "contents": [{"parts": parts}],
        "safetySettings": [
            {"category": c, "threshold": "BLOCK_NONE"}
            for c in [
                "HARM_CATEGORY_HARASSMENT",
                "HARM_CATEGORY_HATE_SPEECH",
                "HARM_CATEGORY_SEXUALLY_EXPLICIT",
                "HARM_CATEGORY_DANGEROUS_CONTENT",
                "HARM_CATEGORY_CIVIC_INTEGRITY",
            ]
        ],
        "generationConfig": {"responseMimeType": "application/json", "temperature": 0.0, "maxOutputTokens": 8192},
    }
    models_to_try = [model, "gemini-3.5-flash", "gemini-flash-latest", "gemini-3.5-flash-lite"]
    seen_m = []
    for mm in models_to_try:
        if mm and mm not in seen_m:
            seen_m.append(mm)
    last_err = None
    for attempt in range(6):
        m = seen_m[attempt % len(seen_m)]
        try:
            req = urllib.request.Request(
                f"https://generativelanguage.googleapis.com/v1beta/models/{m}:generateContent?key={key}",
                data=json.dumps(payload).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=120) as resp:
                res = json.loads(resp.read().decode("utf-8"))
            cand0 = (res.get("candidates") or [{}])[0]
            content_parts = (cand0.get("content") or {}).get("parts") or []
            if not content_parts:
                reason = str(cand0.get("finishReason") or "UNKNOWN")
                if "RECITATION" in reason:
                    raise ValueError(f"RECITATION on {m}")
                raise RuntimeError(f"Empty parts (finishReason={reason})")
            txt = content_parts[0]["text"]
            data = json.loads(txt)
            if isinstance(data, list):
                return data
            if isinstance(data, dict) and isinstance(data.get("questions"), list):
                return data["questions"]
        except ValueError:
            raise
        except Exception as e:
            last_err = f"{m}: {e}"
            print(f"    [retry {attempt+1}] {last_err}")
            time.sleep(1.5 * (attempt + 1))
    raise RuntimeError(f"Gemini Vision failed: {last_err}")


def ocr_text_fallback_extract(pno: int, side: str, prompt: str, key: str, model: str) -> list[dict]:
    """Use embedded column-sorted text + WinRT OCR text when an image triggers RECITATION."""
    from import_single_pdf import extract_smart_pages
    doc = fitz.open(PDF_PATH)
    pg = doc[pno - 1]
    w = pg.rect.width
    x_min, x_max = (0, w * 0.50) if side == "L" else (w * 0.50, w)
    col_mid = (x_min + x_max) * 0.52
    c1, c2 = [], []
    for b in pg.get_text("dict").get("blocks", []):
        for ln in b.get("lines", []):
            x0, y0, _, _ = ln["bbox"]
            txt = "".join(sp["text"] for sp in ln["spans"]).strip()
            if not txt or x0 < x_min - 5 or x0 > x_max + 5:
                continue
            (c1 if x0 < col_mid else c2).append((y0, x0, txt))
    c1.sort(key=lambda t: (round(t[0] / 8), t[1]))
    c2.sort(key=lambda t: (round(t[0] / 8), t[1]))
    raw_txt = "\n".join([t[2] for t in c1] + [t[2] for t in c2])
    text_prompt = prompt + "\n\nSOURCE OCR TEXT:\n" + raw_txt
    payload = {
        "contents": [{"parts": [{"text": text_prompt}]}],
        "generationConfig": {"responseMimeType": "application/json", "temperature": 0.0, "maxOutputTokens": 8192},
    }
    req = urllib.request.Request(
        f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={key}",
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=90) as resp:
        res = json.loads(resp.read().decode("utf-8"))
    txt = res["candidates"][0]["content"]["parts"][0]["text"]
    data = json.loads(txt)
    return data if isinstance(data, list) else data.get("questions", [])


def render_book_halves() -> list[tuple[int, int, str, str]]:
    """Render pages 4..57 into individual single book pages (left/right halves), skipping Page 4 Left TOC."""
    os.makedirs(PAGES_CACHE_DIR, exist_ok=True)
    doc = fitz.open(PDF_PATH)
    halves = []
    idx = 0
    mat = fitz.Matrix(180 / 72.0, 180 / 72.0)
    for pno in range(4, 58):  # pages 4..57 contain Q.1..Q.959
        pg = doc[pno - 1]
        w, h = pg.rect.width, pg.rect.height
        # Slightly overlapping center spine so spine-edge text never clips
        sides = [("R", w * 0.492, w)] if pno == 4 else [("L", 0, w * 0.508), ("R", w * 0.492, w)]
        for side, x0, x1 in sides:
            idx += 1
            png_path = os.path.join(PAGES_CACHE_DIR, f"book_{idx:03d}_p{pno:02d}{side}.png")
            if not os.path.exists(png_path):
                pg.get_pixmap(matrix=mat, clip=fitz.Rect(x0, 0, x1, h)).save(png_path)
            halves.append((idx, pno, side, png_path))
    return halves


def build_prompt() -> str:
    topics_desc = "\n".join(f"{n}. {name}" for n, name in TOPICS_10)
    return f"""Extract ALL numbered MCQs visible on this scanned 2-column book page in strict column order (left column top-to-bottom, then right column top-to-bottom).
Return ONLY a JSON array of objects:
[{{
  "q_number": int,
  "question_stem": str,
  "options": [opt_a, opt_b, opt_c, opt_d],
  "correct_letter": "a" | "b" | "c" | "d" | null,
  "explanation": str | null,
  "topic_num": int
}}]

Strict accuracy rules:
1. Never invent or guess any option or answer letter. Copy question text, options (a)-(d) (strip "(a) ", "(b) ", etc. prefix from options), and "Ans.:(x)" faithfully.
2. Preserve Assertion (A) / Reason (R) / Codes / Match List-I & List-II (format Match lists as clean lines `(a) ... (i) ...` or tab-separated) cleanly inside question_stem.
3. Capture any printed "Note: ..." right below the question into "explanation" (without the "Note:" prefix).
4. If a question is cut across a column/page break and misses options or answer on this single page, STILL output what is visible (you can omit only if < 2 words) or leave incomplete options/null.
5. For "topic_num", pick the single best matching chapter number (1 to 10) from the book Contents below:
{topics_desc}"""


def merge_best(existing: dict | None, cand: dict) -> dict:
    if existing is None:
        return cand
    # Prefer the version with 4 non-empty options, non-null correct_letter, longer stem/explanation
    def score(d):
        opts = [str(x).strip() for x in (d.get("options") or []) if str(x).strip()]
        return (
            1 if len(opts) == 4 else 0,
            1 if str(d.get("correct_letter") or "").lower() in ("a", "b", "c", "d") else 0,
            len(str(d.get("question_stem") or "")),
            len(str(d.get("explanation") or "")),
        )
    if score(cand) > score(existing):
        # Preserve explanation/correct_letter if missing in cand
        if not cand.get("explanation") and existing.get("explanation"):
            cand["explanation"] = existing["explanation"]
        if not cand.get("correct_letter") and existing.get("correct_letter"):
            cand["correct_letter"] = existing["correct_letter"]
        return cand
    if not existing.get("explanation") and cand.get("explanation"):
        existing["explanation"] = cand["explanation"]
    if not existing.get("correct_letter") and cand.get("correct_letter"):
        existing["correct_letter"] = cand["correct_letter"]
    return existing


def main():
    load_env()
    key = os.environ.get("GEMINI_API_KEY", "")
    model = os.environ.get("GEMINI_MODEL", "gemini-3.5-flash-lite")
    if not key:
        raise RuntimeError("GEMINI_API_KEY not found in .env")

    halves = render_book_halves()
    print(f"Rendered/verified {len(halves)} book pages (p4R..p57R).")

    prompt = build_prompt()
    page_results_path = os.path.join("raw_cache", "avneesh_p1_by_page.json")
    by_page = {}
    if os.path.exists(page_results_path):
        with open(page_results_path, "r", encoding="utf-8") as f:
            by_page = json.load(f)

    todo = [h for h in halves if str(h[0]) not in by_page]
    print(f"Pages needing extraction: {len(todo)} (cached: {len(by_page)})")

    if todo:
        def process_one(h):
            idx, pno, side, png_path = h
            with open(png_path, "rb") as pf:
                b64 = base64.b64encode(pf.read()).decode("ascii")
            try:
                items = call_gemini_vision([b64], prompt, key, model)
            except Exception:
                items = ocr_text_fallback_extract(pno, side, prompt, key, model)
            for it in items:
                it["_src_page"] = pno
                it["_book_idx"] = idx
            return str(idx), items

        with concurrent.futures.ThreadPoolExecutor(max_workers=3) as ex:
            futs = [ex.submit(process_one, h) for h in todo]
            done = 0
            for fut in concurrent.futures.as_completed(futs):
                try:
                    k, items = fut.result()
                    by_page[k] = items
                    done += 1
                    print(f"  Extracted {done}/{len(todo)} remaining pages (total cached: {len(by_page)})...")
                    with open(page_results_path, "w", encoding="utf-8") as f:
                        json.dump(by_page, f, ensure_ascii=False, indent=1)
                except Exception as ex_page:
                    print("  Page failed:", ex_page)

    with open(page_results_path, "w", encoding="utf-8") as f:
        json.dump(by_page, f, ensure_ascii=False, indent=1)

    # Assemble Q1..Q959
    by_q: dict[int, dict] = {}
    for k in sorted(by_page, key=lambda x: int(x)):
        for it in by_page[k]:
            try:
                qn = int(it.get("q_number") or 0)
            except Exception:
                continue
            if 1 <= qn <= 959:
                by_q[qn] = merge_best(by_q.get(qn), it)

    def is_complete(d: dict | None) -> bool:
        if not d:
            return False
        opts = [str(x).strip() for x in (d.get("options") or []) if str(x).strip()]
        return len(opts) == 4 and bool(str(d.get("question_stem") or "").strip())

    missing_or_broken = [n for n in range(1, 960) if not is_complete(by_q.get(n)) or not by_q[n].get("correct_letter")]
    print(f"Initial pass: total Qs={len(by_q)}/959, missing/incomplete/unkeyed={len(missing_or_broken)} -> {missing_or_broken[:30]}")

    # Pass 2: Repair page-boundary / incomplete questions by sending overlapping spread (h, h+1)
    if missing_or_broken:
        # Map approximate book page index for each question via neighboring known questions
        known = sorted((n, by_q[n]["_book_idx"]) for n in by_q if "_book_idx" in by_q[n])
        def guess_book_idx(target_n: int) -> int:
            best = 1
            for kn, kb in known:
                if kn <= target_n:
                    best = kb
                else:
                    break
            return best

        # Group missing questions into consecutive spread pairs (idx, idx+1)
        repair_batches: dict[int, list[int]] = {}
        for mn in missing_or_broken:
            bi = guess_book_idx(mn)
            repair_batches.setdefault(bi, []).append(mn)

        halves_map = {h[0]: h for h in halves}
        topics_desc = "\n".join(f"{n}. {name}" for n, name in TOPICS_10)
        doc = fitz.open(PDF_PATH)

        def get_half_col_text(bi: int) -> str:
            if bi not in halves_map:
                return ""
            _, pno, side, _ = halves_map[bi]
            pg = doc[pno - 1]
            w = pg.rect.width
            x_min, x_max = (0, w * 0.505) if side == "L" else (w * 0.495, w)
            col_mid = (x_min + x_max) * 0.52
            c1, c2 = [], []
            for b in pg.get_text("dict").get("blocks", []):
                for ln in b.get("lines", []):
                    x0, y0, _, _ = ln["bbox"]
                    txt = "".join(sp["text"] for sp in ln["spans"]).strip()
                    if not txt or x0 < x_min - 4 or x0 > x_max + 4:
                        continue
                    (c1 if x0 < col_mid else c2).append((y0, x0, txt))
            c1.sort(key=lambda t: (round(t[0] / 8), t[1]))
            c2.sort(key=lambda t: (round(t[0] / 8), t[1]))
            return f"=== BOOK PAGE {bi} (PDF p.{pno}{side}) ===\n" + "\n".join([t[2] for t in c1] + [t[2] for t in c2])

        # Group batches of ~6 page pairs per single text prompt to avoid 429 rate limits!
        bi_keys = sorted(repair_batches.keys())
        chunk_size = 5
        print(f"Running fast text-layer Pass 2 boundary repair across {len(bi_keys)} page pairs ({(len(bi_keys)+chunk_size-1)//chunk_size} grouped batches)...")
        for start_i in range(0, len(bi_keys), chunk_size):
            chunk_bis = bi_keys[start_i : start_i + chunk_size]
            target_nums = []
            needed_pages = set()
            for bi in chunk_bis:
                target_nums.extend(repair_batches[bi])
                needed_pages.add(bi)
                needed_pages.add(bi + 1)
            combined_txt = "\n\n".join(get_half_col_text(p_i) for p_i in sorted(needed_pages) if p_i in halves_map)
            rp_prompt = f"""From the column-ordered OCR book pages below, extract ONLY question number(s): {sorted(set(target_nums))}.
Some questions span across column/page boundaries. Combine the full stem, all 4 options (a)-(d), printed Ans.:(x), and any Note: explanation! Fix obvious OCR typos if unambiguous, but never invent missing answers.
Return ONLY a JSON array:
[{{"q_number": int, "question_stem": str, "options": [a,b,c,d], "correct_letter": "a"|"b"|"c"|"d"|null, "explanation": str|null, "topic_num": int}}]
Topics (1-10):
{topics_desc}

BOOK TEXT:
{combined_txt}"""
            payload = {
                "contents": [{"parts": [{"text": rp_prompt}]}],
                "generationConfig": {"responseMimeType": "application/json", "temperature": 0.0, "maxOutputTokens": 8192},
            }
            for attempt in range(4):
                try:
                    req = urllib.request.Request(
                        f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={key}",
                        data=json.dumps(payload).encode("utf-8"),
                        headers={"Content-Type": "application/json"},
                        method="POST",
                    )
                    with urllib.request.urlopen(req, timeout=90) as resp:
                        res = json.loads(resp.read().decode("utf-8"))
                    txt = res["candidates"][0]["content"]["parts"][0]["text"]
                    arr = json.loads(txt)
                    if isinstance(arr, dict):
                        arr = arr.get("questions", [])
                    for it in arr:
                        try:
                            qn = int(it.get("q_number") or 0)
                        except Exception:
                            continue
                        if 1 <= qn <= 959:
                            it["_src_page"] = halves_map[chunk_bis[0]][1]
                            it["_book_idx"] = chunk_bis[0]
                            by_q[qn] = merge_best(by_q.get(qn), it)
                    break
                except Exception as r_err:
                    print(f"  Batch {start_i//chunk_size + 1} retry {attempt+1}: {r_err}")
                    time.sleep(3.0 * (attempt + 1))

        # Targeted Pass 3: Vision repair ONLY for any still-incomplete questions (strictly rate-limited, 1 by 1)
        still_bad = [n for n in range(1, 960) if not is_complete(by_q.get(n))]
        if still_bad:
            print(f"Running targeted Pass 3 Vision repair on {len(still_bad)} remaining incomplete Qs: {still_bad}")
            rem_batches: dict[int, list[int]] = {}
            for mn in still_bad:
                rem_batches.setdefault(guess_book_idx(mn), []).append(mn)
            for bi, qlist in rem_batches.items():
                imgs = []
                for cand_i in [bi, bi + 1]:
                    if cand_i in halves_map:
                        with open(halves_map[cand_i][3], "rb") as pf:
                            imgs.append(base64.b64encode(pf.read()).decode("ascii"))
                v_prompt = f"""Look at these 2 consecutive scanned book pages and extract ONLY question(s) {qlist} completely (stem, all 4 options, printed Ans.:(x), and Note: explanation). Return JSON array."""
                try:
                    for it in call_gemini_vision(imgs, v_prompt, key, model):
                        qn = int(it.get("q_number") or 0)
                        if 1 <= qn <= 959:
                            it["_src_page"] = halves_map[bi][1]
                            it["_book_idx"] = bi
                            by_q[qn] = merge_best(by_q.get(qn), it)
                except Exception as ve:
                    print(f"  Pass 3 note for {qlist}: {ve}")
                time.sleep(1.5)

    final_missing = [n for n in range(1, 960) if not is_complete(by_q.get(n))]
    final_unkeyed = [n for n in range(1, 960) if n in by_q and not by_q[n].get("correct_letter")]
    print(f"FINAL CHECK: Complete={959 - len(final_missing)}/959 | Missing={final_missing} | Unkeyed={final_unkeyed}")

    out_list = [by_q[n] for n in sorted(by_q)]
    with open(CACHE_PATH, "w", encoding="utf-8") as f:
        json.dump(out_list, f, ensure_ascii=False, indent=2)
    print(f"Saved {len(out_list)} questions to {CACHE_PATH}")


if __name__ == "__main__":
    main()
