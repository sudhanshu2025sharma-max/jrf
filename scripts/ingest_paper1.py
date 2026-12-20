import glob
import json
import os
import re
import sqlite3
from typing import Any, Dict, List, Optional, Tuple
import fitz

from topic_classifier import classify_question, detect_question_pattern

DB_PATH = os.path.join("db", "ugc_net.db")
IMG_OUT_DIR = os.path.join("public", "q_images")

HEADER_PATTERNS = [
    re.compile(r"^Get in touch with Human Peritus.*$", re.I),
    re.compile(r"^Human Peritus\s*\|.*Page\s*\d+\s*of\s*\d+.*$", re.I),
    re.compile(r"^Call:\s*9717781110.*$", re.I),
    re.compile(r"^UGC NET Paper 1\s*(?:–|-)?\s*.*$", re.I),
    re.compile(r"^Held on\s+.*$", re.I),
    re.compile(r"^December\s+\d{4}.*Maximum Marks.*$", re.I),
    re.compile(r"^June\s+\d{4}.*Maximum Marks.*$", re.I),
]


def clean_line(line: str) -> str:
    s = line.strip()
    for pat in HEADER_PATTERNS:
        if pat.match(s):
            return ""
    return line.rstrip()


def parse_paper_meta(pdf_path: str) -> Dict[str, Any]:
    norm = pdf_path.replace("\\", "/")
    parts = norm.split("/")
    cycle = parts[-2] if len(parts) >= 2 else "Unknown"
    fname = os.path.basename(pdf_path)
    stem = os.path.splitext(fname)[0]
    # e.g. "01 Oct 2022- Evening Shift- UGC NET Paper 1"
    title = re.sub(r"\s*-\s*UGC NET Paper\s*1$", "", stem, flags=re.I).strip()
    shift = None
    if re.search(r"morning", title, re.I):
        shift = "Morning"
    elif re.search(r"evening", title, re.I):
        shift = "Evening"

    m_date = re.search(r"(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})", title)
    exam_date = None
    if m_date:
        day, mon, yr = m_date.groups()
        months = {
            "jan": "01", "january": "01", "feb": "02", "february": "02",
            "mar": "03", "march": "03", "apr": "04", "april": "04",
            "may": "05", "jun": "06", "june": "06", "jul": "07", "july": "07",
            "aug": "08", "august": "08", "sep": "09", "sept": "09", "september": "09",
            "oct": "10", "october": "10", "nov": "11", "november": "11",
            "dec": "12", "december": "12",
        }
        mm = months.get(mon.lower(), "01")
        exam_date = f"{yr}-{mm}-{int(day):02d}"

    slug = re.sub(r"[^a-z0-9]+", "_", f"{cycle}_{title}".lower()).strip("_")
    paper_id = f"p1_{slug}"
    return {
        "id": paper_id,
        "paper_type": "PAPER_1",
        "subject": "General Paper on Teaching & Research Aptitude",
        "title": title,
        "cycle": cycle,
        "exam_date": exam_date,
        "shift": shift,
        "source_file": norm,
    }


def extract_page_tables_and_images(doc: fitz.Document, paper_id: str) -> Tuple[Dict[int, List[Any]], Dict[int, List[Dict[str, Any]]]]:
    page_tables: Dict[int, List[Any]] = {}
    page_images: Dict[int, List[Dict[str, Any]]] = {}

    for pno, page in enumerate(doc):
        # Extract tables only on early DI pages with moderate vector drawings (skip ultra-dense vector graphics that stall PyMuPDF)
        draw_cnt = len(page.get_drawings()) if pno < 2 else 0
        if pno < 2 and 4 <= draw_cnt <= 250:
            try:
                tf = page.find_tables()
                if tf and tf.tables:
                    tlist = []
                    for t in tf.tables:
                        rows = t.extract()
                        cleaned_rows = [
                            [re.sub(r"\s+", " ", (c or "")).strip() for c in row]
                            for row in rows
                        ]
                        # filter empty tables
                        if any(any(c for c in r) for r in cleaned_rows) and len(cleaned_rows) >= 2:
                            tlist.append({"bbox": list(t.bbox), "rows": cleaned_rows})
                    if tlist:
                        page_tables[pno + 1] = tlist
            except Exception:
                pass

        # Extract meaningful non-logo images
        imgs = page.get_images(full=True)
        if imgs:
            saved_imgs = []
            for idx, im in enumerate(imgs):
                xref = im[0]
                w, h = im[2], im[3]
                if w < 120 or h < 70:
                    continue
                try:
                    rects = page.get_image_rects(xref)
                    bbox = list(rects[0]) if rects else [0, 0, w, h]
                    pix = fitz.Pixmap(doc, xref)
                    if pix.n - pix.alpha > 3:
                        pix = fitz.Pixmap(fitz.csRGB, pix)
                    os.makedirs(IMG_OUT_DIR, exist_ok=True)
                    img_name = f"{paper_id}_p{pno+1}_{idx}.png"
                    pix.save(os.path.join(IMG_OUT_DIR, img_name))
                    saved_imgs.append({"url": f"/q_images/{img_name}", "bbox": bbox})
                except Exception:
                    pass
            if saved_imgs:
                page_images[pno + 1] = saved_imgs

    return page_tables, page_images


def extract_lines_with_meta(doc: fitz.Document) -> List[Dict[str, Any]]:
    all_lines = []
    for pno, page in enumerate(doc):
        text_dict = page.get_text("dict")
        for block in text_dict.get("blocks", []):
            if block.get("type") != 0:
                continue
            for line in block.get("lines", []):
                txt = "".join(s.get("text", "") for s in line.get("spans", []))
                cleaned = clean_line(txt)
                if cleaned.strip() == "":
                    continue
                bbox = line.get("bbox", [0, 0, 0, 0])
                all_lines.append({
                    "page": pno + 1,
                    "y0": bbox[1],
                    "y1": bbox[3],
                    "text": cleaned.strip(),
                })
    return all_lines


def build_structured_question(stem: str, pattern: str) -> Optional[str]:
    data: Dict[str, Any] = {"pattern": pattern}
    if pattern == "STATEMENT_I_II":
        m1 = re.search(r"Statement\s*I\s*[:：]\s*(.*?)(?=Statement\s*II\s*[:：]|$)", stem, re.S | re.I)
        m2 = re.search(r"Statement\s*II\s*[:：]\s*(.*?)(?=In\s*(?:the\s*)?light\s*of|Choose\s*the|$)", stem, re.S | re.I)
        if m1 and m2:
            data["statement_1"] = re.sub(r"\s+", " ", m1.group(1)).strip()
            data["statement_2"] = re.sub(r"\s+", " ", m2.group(1)).strip()
            return json.dumps(data, ensure_ascii=False)
    elif pattern == "ASSERTION_REASON":
        ma = re.search(r"Assertion\s*\(?A\)?\s*[:：]\s*(.*?)(?=Reason\s*\(?R\)?\s*[:：]|$)", stem, re.S | re.I)
        mr = re.search(r"Reason\s*\(?R\)?\s*[:：]\s*(.*?)(?=In\s*(?:the\s*)?light\s*of|Choose\s*the|$)", stem, re.S | re.I)
        if ma and mr:
            data["assertion"] = re.sub(r"\s+", " ", ma.group(1)).strip()
            data["reason"] = re.sub(r"\s+", " ", mr.group(1)).strip()
            return json.dumps(data, ensure_ascii=False)
    elif pattern in ("MULTI_STATEMENT", "SEQUENCE"):
        items = re.findall(r"(?m)^\s*([A-E])\.\s+(.+?)(?=(?:\n\s*[A-E]\.\s)|(?:\n\s*Choose\s)|$)", stem, re.S)
        if items:
            data["items"] = [{"label": k, "text": re.sub(r"\s+", " ", v).strip()} for k, v in items]
            return json.dumps(data, ensure_ascii=False)
    return None


def parse_paper1_pdf(pdf_path: str) -> Tuple[Dict[str, Any], List[Dict[str, Any]], List[Dict[str, Any]]]:
    meta = parse_paper_meta(pdf_path)
    paper_id = meta["id"]
    doc = fitz.open(pdf_path)
    page_tables, page_images = extract_page_tables_and_images(doc, paper_id)
    lines = extract_lines_with_meta(doc)

    # Identify question start indices
    # Formats verified: `1.) ...` (131 PDFs) and `1. ...` (16 PDFs), sometimes `1.)` alone on a line
    q_start_re = re.compile(r"^(\d{1,2})\.\)?\s*(.*)$")
    dir_re = re.compile(r"^Directions\s*\(?Questions?\s*(\d{1,2})\s*[–\-to]+\s*(\d{1,2})\)?\s*[:：]?", re.I)

    # Detect whether this PDF uses `1. opt` style instead of `(1) opt` style
    full_doc_text = "\n".join(x["text"] for x in lines)
    paren_opt_count = len(re.findall(r"(?:^|\s)\([1-4]\)\s+", full_doc_text))
    uses_dot_options = paren_opt_count < 20

    passages: List[Dict[str, Any]] = []
    passage_map_by_q: Dict[int, str] = {}
    current_dir_lines: List[Dict[str, Any]] = []
    in_directions = False
    dir_range: Optional[Tuple[int, int]] = None

    # First pass: collect Directions blocks (Q1-5 DI and Q46-50 RC)
    events = []
    expected_q = 1
    for idx, ln in enumerate(lines):
        txt = ln["text"]
        dm = dir_re.match(txt)
        if dm:
            in_directions = True
            dir_range = (int(dm.group(1)), int(dm.group(2)))
            current_dir_lines = [ln]
            continue
        qm = q_start_re.match(txt)
        if qm and 1 <= int(qm.group(1)) <= 55:
            qnum = int(qm.group(1))
            # In dot-option PDFs (e.g. 2026), options 1..4 start with "1. ..", "2. .."
            # So only treat N. as a question number when it matches monotonic progression (or close to expected_q)
            if uses_dot_options:
                # In dot-option 2026 PDFs, Q2/Q3/Q4 always begin with passage/table prompt ("Read the following..."),
                # whereas options 2./3./4. of Q1/Q2/Q3 are short option values!
                is_q234_opt = qnum in (2, 3, 4) and not re.search(r"Read the following|Study the|Directions|table below", qm.group(2), re.I)
                if not is_q234_opt and (qnum == expected_q or (expected_q < qnum <= expected_q + 2)):
                    expected_q = qnum + 1
                else:
                    if in_directions:
                        current_dir_lines.append(ln)
                    continue
            else:
                if qnum >= expected_q and qnum <= expected_q + 4:
                    expected_q = qnum + 1
            if in_directions and dir_range:
                p_text = "\n".join(x["text"] for x in current_dir_lines)
                p_pages = sorted(set(x["page"] for x in current_dir_lines))
                ptype = "DI_TABLE" if dir_range[0] <= 5 else "RC_PASSAGE"
                pid = f"{paper_id}_pass_{dir_range[0]}_{dir_range[1]}"
                t_json = None
                img_url = None
                for pg in p_pages:
                    if pg in page_tables and ptype == "DI_TABLE":
                        t_json = json.dumps(page_tables[pg][0]["rows"], ensure_ascii=False)
                    if pg in page_images:
                        img_url = page_images[pg][0]["url"]
                passages.append({
                    "id": pid,
                    "paper_id": paper_id,
                    "passage_type": ptype,
                    "title": f"Questions {dir_range[0]}–{dir_range[1]}",
                    "content_text": p_text,
                    "table_json": t_json,
                    "image_url": img_url,
                })
                for qn in range(dir_range[0], dir_range[1] + 1):
                    passage_map_by_q[qn] = pid
                in_directions = False
                dir_range = None
                current_dir_lines = []
            events.append((idx, qnum, qm.group(2)))
        elif in_directions:
            current_dir_lines.append(ln)

    # Slice question blocks
    questions: List[Dict[str, Any]] = []
    seen_qnums = set()

    for ei, (start_idx, qnum, first_rest) in enumerate(events):
        # Avoid false positives like "1. First point" inside a passage/question if qnum <= last seen - 2
        if qnum in seen_qnums:
            continue
        if seen_qnums and qnum > max(seen_qnums) + 5:
            # likely a numbered item inside a question body
            continue

        end_idx = events[ei + 1][0] if ei + 1 < len(events) else len(lines)
        # Check if next event is actually a sub-number inside this question (rare) - handled by seen_qnums/opt check
        block_lines = lines[start_idx:end_idx]

        # Stop block before a new Directions block if one starts before next question
        clean_block = []
        for bl in block_lines:
            if dir_re.match(bl["text"]) and bl is not block_lines[0]:
                break
            clean_block.append(bl)
        block_lines = clean_block

        # Build text lines starting with first_rest
        raw_lines = [first_rest] + [b["text"] for b in block_lines[1:]]
        full_block = "\n".join(raw_lines).strip()

        # Extract options (1)-(4) OR `1. ... 2. ... 3. ... 4. ...`
        opt_matches = list(re.finditer(r"(?:^|\s)\(([1-4])\)\s*", full_block))
        if not opt_matches and uses_dot_options:
            opt_matches = list(re.finditer(r"(?m)^([1-4])\.\s+", full_block))
        opt1 = opt2 = opt3 = opt4 = ""
        stem = full_block

        # Find valid 1->2->3->4 tail sequence
        chosen_pos = None
        for i in range(len(opt_matches) - 3):
            if (
                opt_matches[i].group(1) == "1"
                and opt_matches[i + 1].group(1) == "2"
                and opt_matches[i + 2].group(1) == "3"
                and opt_matches[i + 3].group(1) == "4"
            ):
                chosen_pos = opt_matches[i : i + 4]
        if chosen_pos:
            stem = full_block[: chosen_pos[0].start()].strip()
            opt1 = re.sub(r"\s+", " ", full_block[chosen_pos[0].end() : chosen_pos[1].start()]).strip()
            opt2 = re.sub(r"\s+", " ", full_block[chosen_pos[1].end() : chosen_pos[2].start()]).strip()
            opt3 = re.sub(r"\s+", " ", full_block[chosen_pos[2].end() : chosen_pos[3].start()]).strip()
            opt4 = re.sub(r"\s+", " ", full_block[chosen_pos[3].end() :]).strip()
        else:
            # Skip malformed non-question blocks
            continue

        # Handle embedded repeated passages in 2026-style PDFs ("Read the following passage and answer...")
        passage_id = passage_map_by_q.get(qnum)
        ptype_hint = "DI_TABLE" if passage_id and "_pass_1_" in passage_id else ("RC_PASSAGE" if passage_id else None)
        q_pages = sorted(set(b["page"] for b in block_lines))
        src_page = q_pages[0] if q_pages else 1
        img_url = None
        table_json_inline = None

        if not passage_id and re.search(r"Read the following passage", stem, re.I):
            if qnum <= 5:
                ptype_hint = "DI_TABLE"
                for pg in q_pages:
                    if pg in page_tables:
                        table_json_inline = json.dumps(page_tables[pg][0]["rows"], ensure_ascii=False)
                        break
            elif qnum >= 46:
                ptype_hint = "RC_PASSAGE"

        # Match image on page if bbox falls near this question block
        if q_pages and src_page in page_images:
            q_y0 = block_lines[0]["y0"]
            q_y1 = block_lines[-1]["y1"]
            for im in page_images[src_page]:
                iy0 = im["bbox"][1]
                if q_y0 - 20 <= iy0 <= q_y1 + 20:
                    img_url = im["url"]
                    break
            if not img_url and len(page_images[src_page]) == 1 and re.search(r"(diagram|snapshot|figure|table|chart|graph|worksheet)", stem, re.I):
                img_url = page_images[src_page][0]["url"]

        pattern = detect_question_pattern(stem, ptype_hint)
        structured_json = build_structured_question(stem, pattern)
        if table_json_inline:
            s_obj = json.loads(structured_json) if structured_json else {"pattern": pattern}
            s_obj["table"] = json.loads(table_json_inline)
            structured_json = json.dumps(s_obj, ensure_ascii=False)

        topic_id, _ = classify_question("PAPER_1", stem + " " + opt1 + " " + opt2, qnum, ptype_hint)
        seen_qnums.add(qnum)

        questions.append({
            "id": f"{paper_id}_q{qnum}",
            "paper_id": paper_id,
            "paper_type": "PAPER_1",
            "q_number": qnum,
            "question_pattern": pattern,
            "topic_id": topic_id,
            "subtopic": None,
            "passage_id": passage_id,
            "question_stem": stem,
            "structured_json": structured_json,
            "option_1": opt1,
            "option_2": opt2,
            "option_3": opt3,
            "option_4": opt4,
            "correct_option": None,
            "answer_source": None,
            "explanation": None,
            "reference_url": None,
            "image_url": img_url,
            "difficulty": "MEDIUM",
            "source_page": src_page,
        })

    meta["total_questions"] = len(questions)
    meta["has_answer_key"] = 0
    return meta, passages, questions


def main():
    os.makedirs("db", exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    with open(os.path.join("scripts", "schema.sql"), "r", encoding="utf-8") as sf:
        conn.executescript(sf.read())

    import sys
    only_incomplete = "--only-incomplete" in sys.argv
    pdfs = sorted(glob.glob(os.path.join("raw_data", "paper1", "**", "*.pdf"), recursive=True))
    if only_incomplete:
        done_files = {
            r[0] for r in conn.execute("SELECT source_file FROM papers WHERE paper_type='PAPER_1' AND total_questions=50").fetchall()
        }
        pdfs = [p for p in pdfs if p.replace("\\", "/") not in done_files]
    print(f"Found {len(pdfs)} Paper 1 PDFs to process", flush=True)

    total_q = 0
    anomalies = []
    from concurrent.futures import ProcessPoolExecutor
    with ProcessPoolExecutor(max_workers=6) as ex:
        for idx, (meta, passages, questions) in enumerate(ex.map(parse_paper1_pdf, pdfs), 1):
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
            conn.execute("DELETE FROM passages WHERE paper_id = ?", (meta["id"],))
            conn.execute("DELETE FROM questions WHERE paper_id = ?", (meta["id"],))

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
            total_q += len(questions)
            if len(questions) != 50:
                anomalies.append((meta["title"], len(questions)))
            if idx % 10 == 0 or idx == len(pdfs):
                conn.commit()
                print(f"Paper 1 progress: {idx}/{len(pdfs)} papers, {total_q} questions", flush=True)

    conn.commit()
    conn.close()
    print(f"Paper 1 DONE: {len(pdfs)} papers, {total_q} questions", flush=True)
    if anomalies:
        print(f"Anomalies ({len(anomalies)} papers != 50 Q):", anomalies[:20], flush=True)


if __name__ == "__main__":
    main()
