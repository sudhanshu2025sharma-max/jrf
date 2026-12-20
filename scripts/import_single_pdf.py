import argparse
import json
import os
import re
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import fitz

from topic_classifier import classify_question, detect_question_pattern
from ingest_paper1 import parse_paper1_pdf
from ingest_paper2 import (
    ANSWER_RE,
    COVER_BIO_RE,
    EXPLANATION_RE,
    NOISE_LINE_RE,
    OPT_LINE_RE,
    Q_NUM_PREFIX_RE,
    REFERENCE_RE,
    build_p2_structured,
    clean_ocr_num,
    parse_answer_digit,
)

IMPORT_Q_NUM_RE = re.compile(
    r"^(?:"
    r"Q(?:uestion)?\s*(?:No\.?)?\s*[.:]?\s*(I|l|\d{1,3}|[1Il][O0]|[1Il]{2})(?:\s*[.):])?"
    r"|"
    r"(\d{1,3}|[1Il][O0]|[1Il]{2})\s*[.):]"
    r")\s+(.+)$",
    re.I,
)
from clean_p2_db import clean_stem_text
from ingest_p1_keys import parse_key_pdf
from ingest_maths import parse_maths_pdf

DB_PATH = os.path.join("db", "ugc_net.db")


BOOK_ANSWER_RE = re.compile(r"^(?:Answer|Ans\.?)\s*[:：\-]?\s*\(?([A-Da-d1-4])\)?", re.I)
BOOK_EXPLANATION_RE = re.compile(r"^(?:Explanation|Solution|Exp|Note)\s*[:：\-]?\s*(.*)$", re.I)
STANDALONE_Q_NUM_RE = re.compile(r"^(?:Q(?:uestion)?\s*[.:]?\s*)?(\d{1,4})\s*[.):]?\s*$", re.I)
BOOK_OPT_LINE_RE = re.compile(r"^(?:([1-4])\s*[.,:)]\s*|\(([A-Da-d1-4])\)\s*|([A-Da-d])\)\s*)(.*)$")
BOOK_HEADER_RE = re.compile(
    r"^(?:"
    r"Objective\s*Compendium.*|"
    r"Information,?\s*Communication\s*and\s*Plagiarism.*|"
    r"Communication\s*and\s*Plagiarism.*|"
    r"Ess\s*Ess\s*Publications.*|"
    r"\([ivxlcdm]+\)|"
    r"List\s*of\s*Question\s*Papers.*"
    r")$",
    re.I,
)


def extract_smart_pages(doc: fitz.Document) -> tuple[list[tuple[int, str]], str]:
    """Read text layer cleanly, ordering 2-column or 4-column landscape spreads and repairing OCR line breaks."""
    cols_detected = 1
    sample_pages = [doc[i] for i in range(min(len(doc), 8)) if len(doc[i].get_text("text").strip()) > 200]
    if sample_pages:
        sp = sample_pages[min(len(sample_pages) - 1, 3)]
        w, h = sp.rect.width, sp.rect.height
        xs = [wd[0] for wd in sp.get_text("words")]
        if w > h * 1.15 and xs:
            q1 = sum(1 for x in xs if 0.03 * w <= x < 0.24 * w)
            q2 = sum(1 for x in xs if 0.27 * w <= x < 0.48 * w)
            q3 = sum(1 for x in xs if 0.51 * w <= x < 0.71 * w)
            q4 = sum(1 for x in xs if 0.74 * w <= x <= 0.96 * w)
            if min(q1, q2, q3, q4) >= 15:
                cols_detected = 4
            elif (q1 + q2) >= 20 and (q3 + q4) >= 20:
                cols_detected = 2
        elif xs:
            left_c = sum(1 for x in xs if x < 0.45 * w)
            right_c = sum(1 for x in xs if x >= 0.52 * w)
            if left_c >= 25 and right_c >= 25:
                cols_detected = 2

    pages_out: list[tuple[int, str]] = []
    for i, pg in enumerate(doc):
        if cols_detected == 1:
            raw = pg.get_text("text")
        else:
            w = pg.rect.width
            cuts = [w * 0.268, w * 0.50, w * 0.732] if cols_detected == 4 else [w * 0.50]
            buckets: list[list[tuple[float, float, str]]] = [[] for _ in range(cols_detected)]
            for b in pg.get_text("dict").get("blocks", []):
                if "lines" not in b:
                    continue
                for ln in b["lines"]:
                    x0, y0, x1, _ = ln["bbox"]
                    txt = "".join(sp["text"] for sp in ln["spans"]).strip()
                    if not txt or BOOK_HEADER_RE.match(txt):
                        continue
                    cx = x0 + 8
                    bidx = 0
                    for c in cuts:
                        if cx >= c:
                            bidx += 1
                    buckets[min(bidx, cols_detected - 1)].append((y0, x0, txt))
            ordered_lines: list[str] = []
            for bk in buckets:
                bk.sort(key=lambda t: (round(t[0] / 8), t[1]))
                ordered_lines.extend(t[2] for t in bk)
            raw = "\n".join(ordered_lines)

        # Repair OCR soft hyphens & split inline Ans / Note / paired options
        raw = raw.replace("\u00ad", "-")
        raw = re.sub(r"-\n([a-z])", r"\1", raw)
        norm_lines: list[str] = []
        for ln in raw.splitlines():
            s = ln.strip()
            if not s or BOOK_HEADER_RE.match(s):
                continue
            # Split inline Ans.:(x) or Note: on the same line
            s = re.sub(r"\s+(Ans\.?\s*[:：]?\s*\(?[A-Da-d1-4]\)?)", r"\n\1", s, flags=re.I)
            # Split inline paired options e.g. "(a) 1950 (b) 1959" or "(e) ... (d) ..."
            if re.search(r"^\([a-eA-E1-4]\)", s):
                s = re.sub(r"\s+(\([b-eB-E2-4]\)\s*)", r"\n\1", s)
            for sub in s.splitlines():
                sub = sub.strip()
                if sub:
                    norm_lines.append(sub)
        pages_out.append((i + 1, "\n".join(norm_lines)))

    # Skip book TOC / front-matter pages before first Ans. or Q.1 if dense TOC exists in pages 1..5
    first_ans_page = None
    for pno, ptxt in pages_out[:8]:
        if any(BOOK_ANSWER_RE.match(l.strip()) or ANSWER_RE.match(l.strip()) for l in ptxt.splitlines()):
            first_ans_page = pno
            break
    if first_ans_page and first_ans_page > 1:
        cleaned_pages = []
        for pno, ptxt in pages_out:
            if pno < first_ans_page:
                continue
            if pno == first_ans_page and ("Name ofQuestion Paper" in ptxt or "Name of Question Paper" in ptxt or "Total" in ptxt[:400]):
                # Trim TOC table lines before actual Q.1
                lines_p = ptxt.splitlines()
                start_idx = 0
                for li, ln in enumerate(lines_p):
                    if re.search(r"(?:^Total$|^WBSET$|^\d+\s*[.):]\s+[A-Z])", ln):
                        start_idx = li + (1 if ln.strip() in ("Total", "WBSET") else 0)
                ptxt = "\n".join(lines_p[start_idx:])
            cleaned_pages.append((pno, ptxt))
        pages_out = cleaned_pages

    mode = f"{cols_detected}COL_TEXT" if cols_detected > 1 else "TEXT_PDF"
    return pages_out, mode
def run_strict_ocr(pdf_path: str) -> list[tuple[int, str]]:
    doc = fitz.open(pdf_path)
    tmp_dir = tempfile.mkdtemp(prefix="netforge_ocr_")
    try:
        img_dir = os.path.join(tmp_dir, "img")
        txt_dir = os.path.join(tmp_dir, "txt")
        os.makedirs(img_dir, exist_ok=True)
        os.makedirs(txt_dir, exist_ok=True)
        man_path = os.path.join(tmp_dir, "manifest.txt")
        mat = fitz.Matrix(150 / 72.0, 150 / 72.0)

        pairs = []
        for i, page in enumerate(doc):
            ip = os.path.abspath(os.path.join(img_dir, f"p{i+1:04d}.png"))
            tp = os.path.abspath(os.path.join(txt_dir, f"p{i+1:04d}.txt"))
            page.get_pixmap(matrix=mat, colorspace=fitz.csGRAY, alpha=False).save(ip)
            pairs.append((ip, tp))

        with open(man_path, "w", encoding="utf-8") as mf:
            for ip, tp in pairs:
                mf.write(f"{ip}\t{tp}\n")

        res = subprocess.run(
            [
                "powershell", "-NoProfile", "-ExecutionPolicy", "Bypass",
                "-File", os.path.join("scripts", "ocr_p2.ps1"),
                "-ManifestPath", man_path,
                "-Threads", "4",
            ],
            capture_output=True,
            text=True,
        )
        if res.returncode != 0:
            raise RuntimeError(f"OCR failed: {res.stderr or res.stdout}")

        pages_text = []
        for i, (_, tp) in enumerate(pairs, 1):
            if os.path.exists(tp):
                with open(tp, "r", encoding="utf-8-sig") as f:
                    pages_text.append((i, f.read()))
            else:
                pages_text.append((i, ""))
        return pages_text
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


def parse_generic_ocr_questions(pages_text: list[tuple[int, str]], paper_id: str, paper_type: str, title: str):
    all_lines = []
    for pno, txt in pages_text:
        for ln in txt.splitlines():
            s = ln.replace("\ufeff", "").strip()
            if not s or NOISE_LINE_RE.match(s) or COVER_BIO_RE.search(s):
                continue
            all_lines.append((pno, s))

    # Detect whether Answer: / Ans.:(x) anchors exist
    ans_indices = [i for i, (_, s) in enumerate(all_lines) if BOOK_ANSWER_RE.match(s) or ANSWER_RE.match(s)]
    questions = []
    skipped = 0

    if ans_indices:
        prev_end = 0
        for a_i, ans_idx in enumerate(ans_indices):
            line_ans = all_lines[ans_idx][1]
            ans_m = BOOK_ANSWER_RE.match(line_ans) or ANSWER_RE.match(line_ans)
            correct_opt = parse_answer_digit(ans_m.group(1)) if ans_m else None
            next_ans_idx = ans_indices[a_i + 1] if a_i + 1 < len(ans_indices) else len(all_lines)

            exp_lines = []
            ref_lines = []
            next_q_start = next_ans_idx
            mode = None
            for j in range(ans_idx + 1, next_ans_idx):
                _, lt = all_lines[j]
                em = BOOK_EXPLANATION_RE.match(lt) or EXPLANATION_RE.match(lt)
                if em:
                    mode = "EXP"
                    rest = em.group(1).strip()
                    if rest:
                        exp_lines.append(rest)
                    continue
                if REFERENCE_RE.match(lt):
                    mode = "REF"
                    rest = REFERENCE_RE.match(lt).group(1).strip()
                    if rest:
                        ref_lines.append(rest)
                    continue
                if IMPORT_Q_NUM_RE.match(lt) or Q_NUM_PREFIX_RE.match(lt) or STANDALONE_Q_NUM_RE.match(lt):
                    next_q_start = j
                    break
                if mode == "EXP":
                    # Stop explanation if an option starts (a question without explicit Q number)
                    if BOOK_OPT_LINE_RE.match(lt) or OPT_LINE_RE.match(lt):
                        next_q_start = j
                        break
                    exp_lines.append(lt)
                elif mode == "REF":
                    ref_lines.append(lt)
                else:
                    next_q_start = j
                    break

            seg = all_lines[prev_end:ans_idx]
            prev_end = next_q_start
            if not seg:
                skipped += 1
                continue

            letter_map = {"A": 1, "B": 2, "C": 3, "D": 4}
            opt_hits = []
            for si, (_, txt) in enumerate(seg):
                om = BOOK_OPT_LINE_RE.match(txt) or OPT_LINE_RE.match(txt)
                if om:
                    raw_lbl = (om.group(1) or om.group(2) or om.group(3) or "").upper()
                    onum = letter_map.get(raw_lbl) or (1 if raw_lbl in ("I", "L") else int(raw_lbl))
                    opt_hits.append((si, onum, (om.group(4) or "").strip()))

            chosen = None
            for k in range(len(opt_hits) - 3):
                window = opt_hits[k : k + 4]
                nums = [x[1] for x in window]
                if nums == [1, 2, 3, 4] or sorted(nums) == [1, 2, 3, 4]:
                    chosen = window

            if not chosen:
                skipped += 1
                continue

            # Sort chosen in document line order to slice text spans, then assign by option number (handles 2x2 skewed OCR grids!)
            chosen_by_line = sorted(chosen, key=lambda c: c[0])
            s0 = chosen_by_line[0][0]
            opt_texts: dict[int, str] = {}
            for ci, (line_i, onum, first_part) in enumerate(chosen_by_line):
                end_i = chosen_by_line[ci + 1][0] if ci + 1 < len(chosen_by_line) else len(seg)
                combined = " ".join(([first_part] if first_part else []) + [x[1] for x in seg[line_i + 1 : end_i]])
                opt_texts[onum] = re.sub(r"\s+", " ", combined).strip()

            stem_raw = "\n".join(x[1] for x in seg[:s0]).strip()
            stem_raw = re.sub(r"^(?:Q\.?\s*)?\d{1,4}\s*[.):]?\s*\n+", "", stem_raw, flags=re.I)
            stem_clean = clean_stem_text(stem_raw)
            opt1 = opt_texts.get(1, "")
            opt2 = opt_texts.get(2, "")
            opt3 = opt_texts.get(3, "")
            opt4 = opt_texts.get(4, "")

            if not stem_clean or not (opt1 and opt2 and opt3 and opt4):
                skipped += 1
                continue

            qn = len(questions) + 1
            pattern = detect_question_pattern(stem_clean)
            topic_id, _ = classify_question(paper_type, f"{stem_clean} {opt1} {opt2}", qn)
            structured = build_p2_structured(stem_clean, pattern, title)
            questions.append({
                "id": f"{paper_id}_q{qn}",
                "paper_id": paper_id,
                "paper_type": paper_type,
                "q_number": qn,
                "question_pattern": pattern,
                "topic_id": topic_id,
                "subtopic": title,
                "passage_id": None,
                "question_stem": stem_clean,
                "structured_json": structured,
                "option_1": opt1,
                "option_2": opt2,
                "option_3": opt3,
                "option_4": opt4,
                "correct_option": correct_opt,
                "answer_source": "OCR_EXTRACTED" if correct_opt else None,
                "explanation": " ".join(exp_lines).strip() if exp_lines else None,
                "reference_url": " ".join(ref_lines).strip() if ref_lines else None,
                "image_url": None,
                "difficulty": "MEDIUM",
                "source_page": seg[0][0],
            })
    else:
        # Unsolved question paper from OCR (split by question numbers + options)
        events = []
        expected_q = 1
        for idx, (pno, ln) in enumerate(all_lines):
            # Ignore option-like prefixes `(a) ...`
            qm = IMPORT_Q_NUM_RE.match(ln)
            if qm and not ln.startswith("("):
                num_tok = qm.group(1) or qm.group(2)
                rest_txt = (qm.group(3) or "").strip()
                qn = clean_ocr_num(num_tok)
                if qn and expected_q <= qn <= expected_q + 5:
                    expected_q = qn + 1
                    events.append((idx, qn, pno, rest_txt))

        for ei, (s_idx, qn, pno, first_rest) in enumerate(events):
            e_idx = events[ei + 1][0] if ei + 1 < len(events) else len(all_lines)
            seg = [(pno, first_rest)] + all_lines[s_idx + 1 : e_idx]
            letter_map = {"A": 1, "B": 2, "C": 3, "D": 4}
            opt_hits = []
            for si, (_, txt) in enumerate(seg):
                om = OPT_LINE_RE.match(txt)
                if om:
                    raw_lbl = (om.group(1) or om.group(2) or om.group(3) or "").upper()
                    onum = letter_map.get(raw_lbl) or (1 if raw_lbl in ("I", "L") else int(raw_lbl))
                    opt_hits.append((si, onum, om.group(4).strip()))
            chosen = None
            for k in range(len(opt_hits) - 3):
                if [opt_hits[k + m][1] for m in range(4)] == [1, 2, 3, 4]:
                    chosen = opt_hits[k : k + 4]
            if not chosen:
                skipped += 1
                continue
            s0, s1, s2, s3 = [c[0] for c in chosen]
            stem_clean = clean_stem_text("\n".join(x[1] for x in seg[:s0]).strip())
            opt1 = re.sub(r"\s+", " ", " ".join([chosen[0][2]] + [x[1] for x in seg[s0 + 1 : s1]])).strip()
            opt2 = re.sub(r"\s+", " ", " ".join([chosen[1][2]] + [x[1] for x in seg[s1 + 1 : s2]])).strip()
            opt3 = re.sub(r"\s+", " ", " ".join([chosen[2][2]] + [x[1] for x in seg[s2 + 1 : s3]])).strip()
            opt4 = re.sub(r"\s+", " ", " ".join([chosen[3][2]] + [x[1] for x in seg[s3 + 1 :]])).strip()
            if not stem_clean or not (opt1 and opt2 and opt3 and opt4):
                skipped += 1
                continue
            seq_n = len(questions) + 1
            pattern = detect_question_pattern(stem_clean)
            topic_id, _ = classify_question(paper_type, f"{stem_clean} {opt1} {opt2}", seq_n)
            questions.append({
                "id": f"{paper_id}_q{seq_n}",
                "paper_id": paper_id,
                "paper_type": paper_type,
                "q_number": seq_n,
                "question_pattern": pattern,
                "topic_id": topic_id,
                "subtopic": title,
                "passage_id": None,
                "question_stem": stem_clean,
                "structured_json": build_p2_structured(stem_clean, pattern, title),
                "option_1": opt1,
                "option_2": opt2,
                "option_3": opt3,
                "option_4": opt4,
                "correct_option": None,
                "answer_source": None,
                "explanation": None,
                "reference_url": None,
                "image_url": None,
                "difficulty": "MEDIUM",
                "source_page": pno,
            })

    return questions, skipped


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--pdf", required=True)
    ap.add_argument("--title", required=True)
    ap.add_argument("--paper-type", choices=["PAPER_1", "PAPER_2", "MATHS"], required=True)
    ap.add_argument("--cycle", default="Custom Import")
    ap.add_argument("--strict-ocr", type=int, default=0)
    ap.add_argument("--key-pdf", default="")
    ap.add_argument("--topic-id", default="")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    doc = fitz.open(args.pdf)
    pages_count = len(doc)
    avg_text = sum(len(p.get_text("text").strip()) for p in doc) / max(1, pages_count)
    # Only trigger heavy image WinRT OCR if the PDF lacks an embedded text layer (< 220 chars/page)
    need_image_ocr = avg_text < 220
    use_ocr = need_image_ocr

    slug = re.sub(r"[^a-z0-9]+", "_", f"{args.cycle}_{args.title}".lower()).strip("_")
    db_paper_type = "PAPER_2" if args.paper_type == "PAPER_2" else "PAPER_1"
    paper_id = f"{'p2' if db_paper_type == 'PAPER_2' else 'p1'}_imp_{slug}"

    passages = []
    questions = []
    skipped = 0
    warnings = []
    extraction_method = "WINDOWS_OCR" if need_image_ocr else "STRICT_TEXT_PDF"

    if not need_image_ocr and not args.strict_ocr and args.paper_type == "MATHS":
        meta, questions = parse_maths_pdf(args.pdf)
        meta["id"] = paper_id
        meta["title"] = args.title
        meta["cycle"] = args.cycle or "Maths Topic-Wise"
        for q in questions:
            q["id"] = f"{paper_id}_q{q['q_number']}"
            q["paper_id"] = paper_id
    elif not need_image_ocr and not args.strict_ocr and args.paper_type == "PAPER_1":
        meta, passages, questions = parse_paper1_pdf(args.pdf)
        meta["id"] = paper_id
        meta["title"] = args.title
        meta["cycle"] = args.cycle
        for p in passages:
            p["paper_id"] = paper_id
        for q in questions:
            q["id"] = f"{paper_id}_q{q['q_number']}"
            q["paper_id"] = paper_id
        if len(questions) == 0:
            use_ocr = True

    if need_image_ocr or args.strict_ocr or args.paper_type == "PAPER_2" or use_ocr:
        if need_image_ocr:
            pages_text = run_strict_ocr(args.pdf)
            extraction_method = "WINDOWS_OCR"
        else:
            pages_text, col_mode = extract_smart_pages(doc)
            extraction_method = f"STRICT_{col_mode}"
        questions, skipped = parse_generic_ocr_questions(pages_text, paper_id, db_paper_type, args.title)
        meta = {
            "id": paper_id,
            "paper_type": db_paper_type,
            "subject": "Library and Information Science" if db_paper_type == "PAPER_2" else "General Paper / Maths",
            "title": args.title,
            "cycle": args.cycle,
            "exam_date": None,
            "shift": None,
            "source_file": args.pdf.replace("\\", "/"),
            "total_questions": len(questions),
            "has_answer_key": 0,
        }

    # Optional explicit Topic/Subject override (e.g., Reasoning, English, custom unit)
    if args.topic_id:
        for q in questions:
            q["topic_id"] = args.topic_id

    # Optional Answer Key PDF
    if args.key_pdf and os.path.exists(args.key_pdf):
        key_map = parse_key_pdf(args.key_pdf)
        for q in questions:
            if q["q_number"] in key_map:
                q["correct_option"] = key_map[q["q_number"]]
                q["answer_source"] = "IMPORTED_KEY_PDF"
        if not key_map:
            warnings.append("Key PDF provided but no answer pairs could be matched.")

    keyed_count = sum(1 for q in questions if q.get("correct_option") is not None)
    meta["total_questions"] = len(questions)
    meta["has_answer_key"] = 1 if keyed_count > 0 else 0

    if len(questions) == 0:
        warnings.append("No valid 4-option MCQs passed strict validation in this PDF.")
    elif not args.dry_run:
        conn = sqlite3.connect(DB_PATH)
        conn.execute(
            """INSERT OR REPLACE INTO papers
               (id, paper_type, subject, title, cycle, exam_date, shift, source_file, total_questions, has_answer_key)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                meta["id"], meta["paper_type"], meta["subject"], meta["title"],
                meta["cycle"], meta["exam_date"], meta["shift"], meta["source_file"],
                meta["total_questions"], meta["has_answer_key"],
            ),
        )
        conn.execute("DELETE FROM passages WHERE paper_id = ?", (paper_id,))
        conn.execute("DELETE FROM questions WHERE paper_id = ?", (paper_id,))
        for p in passages:
            conn.execute(
                """INSERT INTO passages (id, paper_id, passage_type, title, content_text, table_json, image_url)
                   VALUES (?, ?, ?, ?, ?, ?, ?)""",
                (p["id"], p["paper_id"], p["passage_type"], p["title"], p["content_text"], p["table_json"], p["image_url"]),
            )
        conn.executemany(
            """INSERT INTO questions
               (id, paper_id, paper_type, q_number, question_pattern, topic_id, subtopic, passage_id,
                question_stem, structured_json, option_1, option_2, option_3, option_4,
                correct_option, answer_source, explanation, reference_url, image_url, difficulty, source_page)
               VALUES
               (:id, :paper_id, :paper_type, :q_number, :question_pattern, :topic_id, :subtopic, :passage_id,
                :question_stem, :structured_json, :option_1, :option_2, :option_3, :option_4,
                :correct_option, :answer_source, :explanation, :reference_url, :image_url, :difficulty, :source_page)""",
            questions,
        )
        conn.commit()
        conn.close()

    report = {
        "ok": len(questions) > 0,
        "paper_id": paper_id,
        "title": args.title,
        "paper_type": db_paper_type,
        "cycle": args.cycle,
        "extraction_method": extraction_method,
        "pages_scanned": pages_count,
        "questions_detected": len(questions) + skipped,
        "questions_imported": len(questions),
        "questions_keyed": keyed_count,
        "skipped_blocks": skipped,
        "warnings": warnings,
        "imported_questions": [
            {
                "id": q["id"],
                "q_number": q["q_number"],
                "question_pattern": q["question_pattern"],
                "topic_id": q["topic_id"],
                "question_stem": q["question_stem"],
                "option_1": q["option_1"],
                "option_2": q["option_2"],
                "option_3": q["option_3"],
                "option_4": q["option_4"],
                "correct_option": q["correct_option"],
            }
            for q in questions
        ],
    }
    print("__REPORT_JSON__" + json.dumps(report, ensure_ascii=False))


if __name__ == "__main__":
    main()
