import argparse
import hashlib
import json
import os
import re
import sqlite3
import subprocess
import sys
import tempfile
import urllib.parse
import urllib.request
from html import unescape
from bs4 import BeautifulSoup

sys.path.insert(0, os.path.dirname(__file__))
from topic_classifier import classify_question, detect_question_pattern
from ingest_paper2 import build_p2_structured

DB_PATH = os.path.join("db", "ugc_net.db")
OUT_DIR = "UGC NET Paper 2"

# Target UGC NET Paper 2 exam cycles Dec 2020 -> Dec 2025 on lisquiz.com
CYCLES = [
    {
        "slug": "dec_2020_june_2021",
        "title": "UGC NET Dec 2020 & June 2021 (Merged Cycles)",
        "exam_date": "2021-11-24",
        "existing_paper_id": None,
        "labels": ["Dec 2020 - June 2021"],
        "extra_queries": ["UGC-NET December 2020 & June 2021 (Merged Cycles)- Paper 2"],
    },
    {
        "slug": "dec_2022",
        "title": "UGC NET December 2022",
        "exam_date": "2023-03-13",
        "existing_paper_id": "p2_volume_1_ugc_net_december_2022",
        "labels": ["UGC NET December 2022"],
        "extra_queries": [],
    },
    {
        "slug": "dec_2023",
        "title": "NTA UGC NET December 2023",
        "exam_date": "2023-12-13",
        "existing_paper_id": "p2_volume_4_nta_ugc_net_december_2023",
        "labels": ["UGC NET December 2023"],
        "extra_queries": [],
    },
    {
        "slug": "june_2024",
        "title": "UGC NET-JRF June 2024",
        "exam_date": "2024-08-29",
        "existing_paper_id": "p2_volume_6_ugc_net_jrf_june_2024",
        "labels": ["UGC NET June 2024"],
        "extra_queries": [],
    },
    {
        "slug": "dec_2024",
        "title": "UGC NET December 2024",
        "exam_date": "2025-01-06",
        "existing_paper_id": None,
        "labels": ["UGC NET December 2024"],
        "extra_queries": [],
    },
    {
        "slug": "june_2025",
        "title": "UGC NET June 2025",
        "exam_date": "2025-06-27",
        "existing_paper_id": "p2_volume_7_ugc_net_june_2025",
        "labels": ["UGC NET June 2025"],
        "extra_queries": [],
    },
    {
        "slug": "dec_2025",
        "title": "UGC NET December 2025",
        "exam_date": "2025-12-31",
        "existing_paper_id": "p2_volume_7_ugc_net_december_2025",
        "labels": ["UGC NET December 2025"],
        "extra_queries": [],
    },
]


def fetch_json(url: str) -> dict:
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode("utf-8"))


def clean_html_text(raw: str) -> str:
    if not raw:
        return ""
    # Replace <br> and <p> boundaries with newlines before stripping tags
    s = re.sub(r"<br\s*/?>", "\n", raw, flags=re.I)
    s = re.sub(r"</p\s*>", "\n", s, flags=re.I)
    # Handle <table> cleanly as tab-delimited rows for Match List renderer
    if "<table" in s.lower():
        soup = BeautifulSoup(s, "html.parser")
        for tbl in soup.find_all("table"):
            rows_txt = []
            for tr in tbl.find_all("tr"):
                cells = [re.sub(r"\s+", " ", td.get_text(" ", strip=True)) for td in tr.find_all(["th", "td"])]
                if cells:
                    rows_txt.append("\t".join(cells))
            tbl.replace_with("\n" + "\n".join(rows_txt) + "\n")
        s = soup.get_text("\n")
    else:
        s = BeautifulSoup(unescape(s), "html.parser").get_text("\n")

    lines = [re.sub(r"[ \t]+", " ", ln).strip() for ln in s.splitlines()]
    # Preserve blank lines as single linebreaks where meaningful
    out = "\n".join(ln for ln in lines if ln)
    return out.strip()


def extract_part_range(title: str) -> tuple[int, int]:
    # Matches (1-10), (76-90), (141-150), etc.
    m = re.search(r"\((\d{1,3})\s*[-–]\s*(\d{1,3})\)", title)
    if m:
        return int(m.group(1)), int(m.group(2))
    return (9999, 9999)


def letter_to_opt(val: str | int | None) -> int | None:
    if val is None:
        return None
    if isinstance(val, int):
        return val if 1 <= val <= 4 else None
    s = str(val).strip().lower()
    if s in ("a", "1", "option 1"):
        return 1
    if s in ("b", "2", "option 2"):
        return 2
    if s in ("c", "3", "option 3"):
        return 3
    if s in ("d", "4", "option 4"):
        return 4
    m = re.search(r"\b([1-4a-d])\b", s)
    if m:
        return letter_to_opt(m.group(1))
    return None


def strip_opt_prefix(txt: str) -> str:
    txt = re.sub(r"^(?:\([1-4A-Da-d]\)|[1-4A-Da-d][.)])\s*", "", txt.strip())
    return re.sub(r"\s+", " ", txt).strip()


def norm_stem(s: str) -> str:
    # Remove leading Q number + non-alphanumerics for fuzzy duplicate detection
    s2 = re.sub(r"^(?:Q\.?\s*)?\d+\s*[.):]\s*", "", s.strip(), flags=re.I)
    s2 = re.sub(r"read the (?:following|given) passage.*?:\s*", "", s2, flags=re.I | re.S)
    return re.sub(r"[^a-z0-9]", "", s2.lower())


def jaccard_tokens(a: str, b: str) -> float:
    ta = set(re.findall(r"[a-z0-9]{3,}", a.lower()))
    tb = set(re.findall(r"[a-z0-9]{3,}", b.lower()))
    if not ta or not tb:
        return 0.0
    return len(ta & tb) / len(ta | tb)


def parse_lq_quiz(content_html: str, base_q: int, url: str) -> list[dict]:
    """Template A: <div class='lq-quiz'><ol><li>...<li data-correct>...<div data-explain>..."""
    soup = BeautifulSoup(content_html, "html.parser")
    quiz = soup.find("div", class_="lq-quiz")
    if not quiz:
        return []
    out = []
    ol = quiz.find("ol")
    items = ol.find_all("li", recursive=False) if ol else []
    for idx, li in enumerate(items):
        ul = li.find("ul")
        if not ul:
            continue
        opt_lis = ul.find_all("li", recursive=False)
        if len(opt_lis) < 4:
            continue
        options = []
        correct_opt = None
        for oi, oli in enumerate(opt_lis[:4], 1):
            if oli.has_attr("data-correct"):
                correct_opt = oi
            options.append(strip_opt_prefix(clean_html_text(str(oli))))

        exp_div = li.find("div", attrs={"data-explain": True})
        explanation = clean_html_text(exp_div.decode_contents()) if exp_div else None

        # Clone li without ul/exp_div to read question + optional passage
        stem_parts = []
        for child in li.contents:
            if child is ul or child is exp_div:
                continue
            stem_parts.append(str(child))
        full_stem = clean_html_text("".join(stem_parts))

        # Split long embedded comprehension passage if present
        passage_text = None
        pm = re.match(
            r"^(?:Read the (?:following|given) passage.*?)\n+(.{180,}?)\n+([^\n?]{12,}\??)$",
            full_stem,
            re.S | re.I,
        )
        if pm:
            passage_text = pm.group(1).strip()
            stem_clean = pm.group(2).strip()
        else:
            stem_clean = full_stem

        stem_clean = re.sub(r"^\d+\s*[.)]\s+", "", stem_clean).strip()
        out.append({
            "q_num": base_q + idx,
            "stem": stem_clean,
            "passage_text": passage_text,
            "options": options,
            "correct_option": correct_opt,
            "explanation": explanation,
            "image_url": None,
            "source_url": url,
        })
    return out


def parse_form_quiz(content_html: str, base_q: int, url: str) -> list[dict]:
    """Template B: var answer = new Array; answer[1]='d'... + <form>...</form>"""
    ans_map = {}
    for m in re.finditer(r"answer\[(\d+)\]\s*=\s*['\"]([a-dA-D1-4])['\"]", content_html):
        ans_map[int(m.group(1))] = letter_to_opt(m.group(2))

    # Extract form block (do NOT stop at first </form>, some posts close </form> early after Q1)
    fm = re.search(r"<form\b[^>]*>(.*)$", content_html, re.S | re.I)
    if not fm:
        return []
    form_html = fm.group(1)
    # Trim trailing submit/reset controls & scripts
    form_html = re.split(r"<input[^>]*onclick=['\"]result\(\)|<script\b", form_html, maxsplit=1, flags=re.I)[0]

    # Extract shared <hr>passage<hr> if present before questions
    passage_text = None
    hrs = list(re.finditer(r"<hr\b[^>]*>", form_html, re.I))
    if len(hrs) >= 2:
        p_raw = form_html[hrs[0].end() : hrs[1].start()]
        p_clean = clean_html_text(p_raw)
        if len(p_clean) > 120:
            passage_text = p_clean
            form_html = form_html[hrs[1].end() :]

    # Split per question via <input name="q_X" ...>
    soup = BeautifulSoup(form_html, "html.parser")
    inputs = soup.find_all("input", attrs={"name": re.compile(r"^q_\d+$")})
    if not inputs:
        return []

    # Group inputs by q_X
    by_q = {}
    for inp in inputs:
        q_idx = int(inp["name"].split("_")[1])
        by_q.setdefault(q_idx, []).append(inp)

    out = []
    # Also locate chunks sequentially in form_html using regex around name="q_X"
    q_indices = sorted(by_q.keys())
    for qi_pos, q_idx in enumerate(q_indices):
        pat_start = re.compile(
            rf"(?:^|</(?:div|p|br|table|tr)>|<br\s*/?>|\n)\s*(?:<b>)?\s*{q_idx}\s*[.):]" if qi_pos > 0 else rf"^",
            re.S | re.I,
        )
        # Reliable block slice: from previous q_X's last <div id=answer_prev> to this q_X's answer_q_idx
        prev_marker = f"answer_{q_indices[qi_pos - 1]}" if qi_pos > 0 else ""
        curr_marker = f"answer_{q_idx}"
        s_pos = form_html.find(prev_marker)
        if s_pos >= 0:
            s_pos = form_html.find(">", s_pos) + 1
            # advance past closing </div></p>
            tail_p = form_html.find("</div>", s_pos)
            if 0 <= tail_p - s_pos < 40:
                s_pos = tail_p + 6
        else:
            s_pos = 0
        e_pos = form_html.find(curr_marker, s_pos)
        if e_pos < 0:
            e_pos = len(form_html)
        block_html = form_html[s_pos:e_pos]

        # Split block_html at first <input name="q_{q_idx}"
        first_inp = re.search(rf"<input[^>]*name=['\"]q_{q_idx}['\"]", block_html, re.I)
        if not first_inp:
            continue
        stem_html = block_html[: first_inp.start()]
        opts_html = block_html[first_inp.start() :]

        stem_clean = clean_html_text(stem_html)
        # Remove leftover "Read the given passage..." prefix if passage already captured
        if passage_text:
            stem_clean = re.sub(r"^Read the (?:given|following) passage.*?(?:\n|$)", "", stem_clean, flags=re.I).strip()
        stem_clean = re.sub(rf"^{q_idx}\s*[.):]\s*", "", stem_clean).strip()
        img_m = re.search(r'<img[^>]+src=["\']([^"\']+)["\']', stem_html, re.I)
        img_url = img_m.group(1) if img_m else None
        if not stem_clean and img_url:
            stem_clean = f"Match / Answer Question {base_q + qi_pos} (see figure):"

        # Split options by <input ... name="q_{q_idx}" ...>
        opt_splits = re.split(rf"<input[^>]*name=['\"]q_{q_idx}['\"][^>]*>", opts_html, flags=re.I)
        options = [strip_opt_prefix(clean_html_text(part)) for part in opt_splits[1:5]]
        options = [o for o in options if o]
        if len(options) < 4 or not stem_clean:
            continue

        # Notice some papers have passage block embedded right inside stem_clean
        local_passage = passage_text
        if not local_passage and len(stem_clean) > 700 and "passage" in stem_clean.lower():
            lines = stem_clean.splitlines()
            if len(lines) >= 2:
                local_passage = "\n".join(lines[:-1])
                stem_clean = lines[-1]

        out.append({
            "q_num": base_q + qi_pos,
            "stem": stem_clean,
            "passage_text": local_passage,
            "options": options[:4],
            "correct_option": ans_map.get(q_idx),
            "explanation": None,
            "image_url": img_url,
            "source_url": url,
        })
    return out


def _extract_js_literal(code: str, var_name: str, open_ch: str, close_ch: str) -> str | None:
    m = re.search(rf"(?:const|var|let)\s+{var_name}\s*=\s*{re.escape(open_ch)}", code)
    if not m:
        return None
    start = m.end() - 1
    depth = 0
    in_str = None
    esc = False
    for i in range(start, len(code)):
        ch = code[i]
        if in_str:
            if esc:
                esc = False
            elif ch == "\\":
                esc = True
            elif ch == in_str:
                in_str = None
            continue
        if ch in ('"', "'", "`"):
            in_str = ch
        elif ch == open_ch:
            depth += 1
        elif ch == close_ch:
            depth -= 1
            if depth == 0:
                return code[start : i + 1]
    return None


def _escape_newlines_in_js_strings(js_src: str) -> str:
    out = []
    in_str = None
    esc = False
    for ch in js_src:
        if in_str:
            if esc:
                out.append(ch)
                esc = False
            elif ch == "\\":
                out.append(ch)
                esc = True
            elif ch == in_str:
                out.append(ch)
                in_str = None
            elif ch == "\n" and in_str in ('"', "'"):
                out.append("\\n")
            elif ch == "\r" and in_str in ('"', "'"):
                continue
            else:
                out.append(ch)
        else:
            if ch in ('"', "'", "`"):
                in_str = ch
            out.append(ch)
    return "".join(out)


def parse_quizdata_js(content_html: str, base_q: int, url: str) -> list[dict]:
    """Template C: const/var quizData = [ ... ] + referenceParagraphs"""
    for sm in re.finditer(r"<script[^>]*>(.*?)</script>", content_html, re.S | re.I):
        sc = re.sub(r"//<!\[CDATA\[|//\]\]>", "", sm.group(1))
        if "quizData" not in sc:
            continue
        qd_lit = _extract_js_literal(sc, "quizData", "[", "]")
        if not qd_lit:
            continue
        refs_lit = _extract_js_literal(sc, "referenceParagraphs", "{", "}") or "{}"
        runner = (
            f"const quizData = {_escape_newlines_in_js_strings(qd_lit)};\n"
            f"const refs = {_escape_newlines_in_js_strings(refs_lit)};\n"
            "console.log(JSON.stringify({quizData, refs}));"
        )
        res = subprocess.run(["node", "-e", runner], capture_output=True, text=True, timeout=10)
        if res.returncode == 0 and res.stdout.strip():
            try:
                parsed = json.loads(res.stdout.strip().splitlines()[-1])
                qd = parsed.get("quizData", [])
                refs = parsed.get("refs", {})
                out = []
                for idx, item in enumerate(qd):
                    if isinstance(item, list) and len(item) >= 6:
                        stem = clean_html_text(str(item[0]))
                        opts = [strip_opt_prefix(clean_html_text(str(x))) for x in item[1:5]]
                        ans = letter_to_opt(item[5])
                        p_txt = None
                        if refs:
                            if idx < 5 and "firstGroup" in refs:
                                p_txt = clean_html_text(str(refs["firstGroup"]))
                            elif idx >= 5 and "secondGroup" in refs:
                                p_txt = clean_html_text(str(refs["secondGroup"]))
                        out.append({
                            "q_num": base_q + idx,
                            "stem": stem,
                            "passage_text": p_txt,
                            "options": opts,
                            "correct_option": ans,
                            "explanation": None,
                            "image_url": None,
                            "source_url": url,
                        })
                    elif isinstance(item, dict) and "question" in item:
                        img_u = item.get("image")
                        opts = [strip_opt_prefix(clean_html_text(str(x))) for x in item.get("options", [])[:4]]
                        ans = letter_to_opt((int(item["answer"]) + 1) if isinstance(item.get("answer"), int) else item.get("answer"))
                        stem = clean_html_text(str(item.get("question", "")))
                        if img_u and len(stem) < 15:
                            stem = f"Match / View Question {base_q + idx} (see figure):"
                        if len(opts) == 4:
                            out.append({
                                "q_num": base_q + idx,
                                "stem": stem,
                                "passage_text": None,
                                "options": opts,
                                "correct_option": ans,
                                "explanation": None,
                                "image_url": img_u,
                                "source_url": url,
                            })
                if out:
                    return out
            except Exception:
                pass
    return []


def parse_image_answer_post(content_html: str, base_q: int, url: str) -> list[dict]:
    """Template D: <img src="..."> ... Answer: 3 ..."""
    matches = re.findall(r'<img[^>]+src=["\']([^"\']+)["\'][^>]*>.*?Answer\s*:\s*([1-4a-dA-D])', content_html, re.S | re.I)
    if not matches:
        return []
    out = []
    for idx, (img_u, ans_tok) in enumerate(matches):
        out.append({
            "q_num": base_q + idx,
            "stem": f"Match List-I with List-II (Refer to Question Image {base_q + idx}):",
            "passage_text": None,
            "options": ["Option (1)", "Option (2)", "Option (3)", "Option (4)"],
            "correct_option": letter_to_opt(ans_tok),
            "explanation": None,
            "image_url": img_u,
            "source_url": url,
        })
    return out


def ocr_image_urls(questions: list[dict]) -> None:
    """Download image_url items temporarily and run WinRT OCR to get full question + Match List text!"""
    img_qs = [q for q in questions if q.get("image_url") and q["stem"].startswith("Match")]
    if not img_qs:
        return
    tmp_dir = tempfile.mkdtemp(prefix="lisquiz_img_")
    try:
        img_dir = os.path.join(tmp_dir, "img")
        txt_dir = os.path.join(tmp_dir, "txt")
        os.makedirs(img_dir, exist_ok=True)
        os.makedirs(txt_dir, exist_ok=True)
        man_path = os.path.join(tmp_dir, "man.txt")
        pairs = []
        for idx, q in enumerate(img_qs):
            ip = os.path.abspath(os.path.join(img_dir, f"q_{idx}.jpg"))
            tp = os.path.abspath(os.path.join(txt_dir, f"q_{idx}.txt"))
            try:
                req = urllib.request.Request(q["image_url"], headers={"User-Agent": "Mozilla/5.0"})
                with urllib.request.urlopen(req, timeout=20) as r:
                    with open(ip, "wb") as f:
                        f.write(r.read())
                pairs.append((q, ip, tp))
            except Exception:
                pass
        if not pairs:
            return
        with open(man_path, "w", encoding="utf-8") as mf:
            for _, ip, tp in pairs:
                mf.write(f"{ip}\t{tp}\n")
        subprocess.run(
            ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", os.path.join("scripts", "ocr_p2.ps1"), "-ManifestPath", man_path, "-Threads", "4"],
            capture_output=True, text=True, timeout=60
        )
        for q, _, tp in pairs:
            if os.path.exists(tp):
                with open(tp, "r", encoding="utf-8-sig") as f:
                    raw_txt = f.read().strip()
                if len(raw_txt) > 30:
                    # Try splitting out (1)..(4) options if present in image OCR
                    lines = [ln.strip() for ln in raw_txt.splitlines() if ln.strip()]
                    opt_hits = []
                    for li, ln in enumerate(lines):
                        om = re.match(r"^(?:\(?([1-4A-Da-d])\)?[.)]\s+)(.+)$", ln)
                        if om:
                            lbl = om.group(1).upper()
                            on = {"A": 1, "B": 2, "C": 3, "D": 4}.get(lbl) or int(lbl)
                            opt_hits.append((li, on, om.group(2).strip()))
                    chosen = None
                    for k in range(len(opt_hits) - 3):
                        if [opt_hits[k + m][1] for m in range(4)] == [1, 2, 3, 4]:
                            chosen = opt_hits[k : k + 4]
                    if chosen:
                        s0 = chosen[0][0]
                        stem_txt = "\n".join(lines[:s0]).strip()
                        if stem_txt:
                            q["stem"] = re.sub(r"^(?:Q\.?\s*)?\d+\s*[.)]?\s*", "", stem_txt)
                            q["options"] = [c[2] for c in chosen]
                    else:
                        q["stem"] = raw_txt
    finally:
        import shutil
        shutil.rmtree(tmp_dir, ignore_errors=True)


def fetch_cycle_posts(cfg: dict) -> list[dict]:
    posts = {}
    for lb in cfg["labels"]:
        url = f"https://www.lisquiz.com/feeds/posts/default/-/{urllib.parse.quote(lb)}?alt=json&max-results=100"
        d = fetch_json(url)
        for e in d.get("feed", {}).get("entry", []):
            t = e["title"]["$t"]
            u = next((l["href"] for l in e.get("link", []) if l.get("rel") == "alternate"), "")
            posts[u] = (t, u, e.get("content", {}).get("$t", ""))
    for q in cfg["extra_queries"]:
        url = f"https://www.lisquiz.com/feeds/posts/default?alt=json&q={urllib.parse.quote(q)}&max-results=50"
        d = fetch_json(url)
        for e in d.get("feed", {}).get("entry", []):
            t = e["title"]["$t"]
            if "Paper 2" in t and "(" in t:
                u = next((l["href"] for l in e.get("link", []) if l.get("rel") == "alternate"), "")
                posts[u] = (t, u, e.get("content", {}).get("$t", ""))

    # Keep only multipart question posts with numeric ranges (or explicit Match parts), deduplicated cleanly
    filtered = []
    seen_ranges = set()
    for t, u, c in posts.values():
        if "question paper with tentative" in t.lower() or "official answer key" in t.lower():
            continue
        rng = extract_part_range(t)
        if rng == (9999, 9999):
            continue
        # Prefer interactive quiz posts over plain image-only duplicates when same range exists twice
        score = 2 if ("lq-quiz" in c or "var answer" in c or "quizData" in c) else 1
        filtered.append((rng[0], -score, rng, t, u, c))

    filtered.sort()
    chosen_posts = []
    for _, _, rng, t, u, c in filtered:
        # Handle special Dec 2020-June 2021 overlap (91-95) and (95-100) cleanly
        if rng in seen_ranges:
            continue
        seen_ranges.add(rng)
        chosen_posts.append((rng, t, u, c))

    all_qs = []
    for rng, t, u, c in chosen_posts:
        base_q = rng[0]
        qs = []
        if "lq-quiz" in c:
            qs = parse_lq_quiz(c, base_q, u)
        if not qs and "quizData" in c:
            qs = parse_quizdata_js(c, base_q, u)
        if not qs and "var answer" in c:
            qs = parse_form_quiz(c, base_q, u)
        if not qs:
            qs = parse_image_answer_post(c, base_q, u)
        all_qs.extend(qs)

    ocr_image_urls(all_qs)
    # Deduplicate overlapping q_num / stem inside the combined paper itself (e.g. Q95 appearing in 91-95 and 95-100)
    deduped = []
    seen_local = set()
    for q in all_qs:
        nk = norm_stem(q["stem"])[:95]
        if nk in seen_local and len(nk) > 18:
            continue
        seen_local.add(nk)
        deduped.append(q)
    return deduped


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--apply", action="store_true", help="Write missing questions & papers to SQLite + UGC NET folder")
    args = ap.parse_args()

    conn = sqlite3.connect(DB_PATH)
    cur = conn.cursor()
    cur.execute("SELECT id, paper_id, question_stem FROM questions WHERE paper_type='PAPER_2'")
    existing_all = cur.fetchall()

    # Track normalized stems per paper and globally
    global_norms = []
    paper_norms = {}
    for qid, pid, stem in existing_all:
        n = norm_stem(stem)
        global_norms.append((pid, n, stem))
        paper_norms.setdefault(pid, []).append((n, stem))

    os.makedirs(OUT_DIR, exist_ok=True)
    summary = []

    for cfg in CYCLES:
        extracted = fetch_cycle_posts(cfg)
        existing_pid = cfg["existing_paper_id"]

        # Compare each extracted question against existing DB (only deduplicate against that paper when partially present, or exact match globally when paper is missing)
        target_norms = paper_norms.get(existing_pid, []) if existing_pid else []

        new_qs = []
        dups = 0
        for q in extracted:
            nq = norm_stem(q["stem"])
            is_dup = False
            if existing_pid:
                for en, est in target_norms:
                    if nq and en and (nq[:70] == en[:70] or (len(nq) > 25 and (nq[:45] in en or en[:45] in nq)) or jaccard_tokens(q["stem"], est) >= 0.72):
                        is_dup = True
                        break
            if is_dup:
                dups += 1
            else:
                new_qs.append(q)

        summary.append({
            "title": cfg["title"],
            "existing_paper_id": existing_pid,
            "scraped_total": len(extracted),
            "already_in_db": dups,
            "net_new": len(new_qs),
        })
        print(f"{cfg['title']}: scraped={len(extracted)} | already_in_db={dups} | net_new={len(new_qs)}")

        if args.apply:
            target_pid = existing_pid or f"p2_ugc_net_{cfg['slug']}"
            if not existing_pid:
                cur.execute(
                    """INSERT OR REPLACE INTO papers
                       (id, paper_type, subject, title, cycle, exam_date, shift, source_file, total_questions, has_answer_key)
                       VALUES (?, 'PAPER_2', 'Library and Information Science', ?, 'UGC NET Official', ?, NULL, 'lisquiz.com', 0, 1)""",
                    (target_pid, cfg["title"], cfg["exam_date"]),
                )

            # Find current max q_number in target paper
            cur.execute("SELECT COALESCE(MAX(q_number), 0) FROM questions WHERE paper_id = ?", (target_pid,))
            next_qn = cur.fetchone()[0] + 1

            # Group passages cleanly so identical passages share one passage_id
            passage_cache = {}
            for q in new_qs:
                passage_id = None
                if q.get("passage_text"):
                    ph = hashlib.sha1(q["passage_text"].encode("utf-8")).hexdigest()[:12]
                    passage_id = f"{target_pid}_pas_{ph}"
                    if passage_id not in passage_cache:
                        passage_cache[passage_id] = True
                        cur.execute(
                            """INSERT OR IGNORE INTO passages (id, paper_id, passage_type, title, content_text)
                               VALUES (?, ?, 'RC_PASSAGE', ?, ?)""",
                            (passage_id, target_pid, f"Reading Comprehension ({cfg['title']})", q["passage_text"]),
                        )

                qn = next_qn
                next_qn += 1
                stem = q["stem"]
                pattern = "COMPREHENSION" if passage_id else detect_question_pattern(stem)
                if "list-i" in stem.lower() or ("match" in stem.lower() and "\t" in stem):
                    pattern = "MATCH_LIST"
                topic_id, _ = classify_question("PAPER_2", f"{stem} {' '.join(q['options'])}", qn)
                structured = build_p2_structured(stem, pattern, cfg["title"])
                qid = f"{target_pid}_lq_{qn}"

                cur.execute(
                    """INSERT OR REPLACE INTO questions (
                        id, paper_id, paper_type, q_number, question_pattern,
                        topic_id, subtopic, passage_id, question_stem, structured_json,
                        option_1, option_2, option_3, option_4, correct_option,
                        answer_source, explanation, reference_url, image_url, difficulty,
                        source_page
                    ) VALUES (?, ?, 'PAPER_2', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'MEDIUM', ?)""",
                    (
                        qid, target_pid, qn, pattern,
                        topic_id, cfg["title"], passage_id, stem, structured,
                        q["options"][0], q["options"][1], q["options"][2], q["options"][3], q["correct_option"],
                        "LISQUIZ_VERIFIED" if q["correct_option"] else None,
                        q["explanation"], q["source_url"], q["image_url"], q["q_num"],
                    ),
                )

    if args.apply:
        # Move ALL UGC NET Paper 2 papers into the 'UGC NET Official' folder/cycle in DB
        cur.execute(
            """UPDATE papers SET cycle = 'UGC NET Official'
               WHERE paper_type = 'PAPER_2' AND (title LIKE '%UGC NET%' OR title LIKE '%UGC-NET%' OR id LIKE 'p2_ugc_net_%')"""
        )
        # Recompute total_questions & has_answer_key on all UGC NET Official papers
        cur.execute("SELECT id, title, cycle, exam_date FROM papers WHERE paper_type='PAPER_2' AND cycle='UGC NET Official' ORDER BY exam_date, title")
        ugc_papers = cur.fetchall()
        for pid, title, cycle, edate in ugc_papers:
            cur.execute("SELECT COUNT(*), SUM(CASE WHEN correct_option IS NOT NULL THEN 1 ELSE 0 END) FROM questions WHERE paper_id=?", (pid,))
            cnt, keyed = cur.fetchone()
            cur.execute("UPDATE papers SET total_questions=?, has_answer_key=? WHERE id=?", (cnt or 0, 1 if (keyed or 0) > 0 else 0, pid))
        conn.commit()

        # Export all combined UGC NET Paper 2 papers cleanly into 'UGC NET Paper 2/' folder (JSON + readable TXT)
        cur.execute("SELECT id, title, cycle, exam_date FROM papers WHERE paper_type='PAPER_2' AND cycle='UGC NET Official' ORDER BY title")
        for pid, title, cycle, edate in cur.fetchall():
            cur.execute(
                """SELECT q.q_number, q.question_pattern, q.topic_id, ps.content_text, q.question_stem,
                          q.option_1, q.option_2, q.option_3, q.option_4, q.correct_option, q.explanation, q.reference_url
                   FROM questions q
                   LEFT JOIN passages ps ON q.passage_id = ps.id
                   WHERE q.paper_id = ? ORDER BY q.q_number""",
                (pid,),
            )
            q_rows = cur.fetchall()
            safe_name = re.sub(r"[^a-zA-Z0-9._-]+", "_", title).strip("_")
            pack_json = {
                "paper_id": pid,
                "title": title,
                "cycle": cycle,
                "exam_date": edate,
                "total_questions": len(q_rows),
                "questions": [
                    {
                        "q_number": r[0],
                        "question_pattern": r[1],
                        "topic_id": r[2],
                        "passage_text": r[3],
                        "question_stem": r[4],
                        "options": [r[5], r[6], r[7], r[8]],
                        "correct_option": r[9],
                        "explanation": r[10],
                        "source_url": r[11],
                    }
                    for r in q_rows
                ],
            }
            with open(os.path.join(OUT_DIR, f"{safe_name}.json"), "w", encoding="utf-8") as jf:
                json.dump(pack_json, jf, indent=2, ensure_ascii=False)
            with open(os.path.join(OUT_DIR, f"{safe_name}.txt"), "w", encoding="utf-8") as tf:
                tf.write(f"{title} — Complete Combined Question Paper ({len(q_rows)} Questions)\n")
                tf.write("=" * 72 + "\n\n")
                last_pas = None
                for r in q_rows:
                    if r[3] and r[3] != last_pas:
                        last_pas = r[3]
                        tf.write(f"[PASSAGE]\n{r[3]}\n\n")
                    tf.write(f"Q.{r[0]} {r[4]}\n")
                    tf.write(f"  (1) {r[5]}\n  (2) {r[6]}\n  (3) {r[7]}\n  (4) {r[8]}\n")
                    tf.write(f"  Answer: Option ({r[9]})\n")
                    if r[10]:
                        tf.write(f"  Explanation: {r[10]}\n")
                    tf.write("\n")

    conn.close()
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
