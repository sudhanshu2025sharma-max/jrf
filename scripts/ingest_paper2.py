import glob
import json
import os
import re
import sqlite3
from typing import Any, Dict, List, Optional, Tuple

from topic_classifier import classify_question, detect_question_pattern

DB_PATH = os.path.join("db", "ugc_net.db")
OCR_DIR = os.path.join("raw_cache", "p2_ocr")

NOISE_LINE_RE = re.compile(
    r"^(?:"
    r"IMTEYAZUL\s+HAQUE.*|"
    r"Scanned\s+with\s+CamScanner|"
    r"\d+\s*\|\s*Page|"
    r"Page\s*\d+|"
    r"\d{1,3}|"
    r"INSIGNIA\s*:?\s*E-?LEARNING.*|"
    r"\*?INSIGNIA.*ALIGARH.*|"
    r"LIS\s+EXAMS.*|"
    r"SOLVED\s+PAPERS.*|"
    r"VOLUME\s*[-–]\s*\d+.*|"
    r"TABLE\s+OF\s+CONTENT.*|"
    r"S\.?NO\.?\s+PAPER\s+TITLE.*|"
    r"@IMTEYAZULHAQUE.*"
    r")$",
    re.I,
)

COVER_BIO_RE = re.compile(
    r"(?:"
    r"passionate educator|founder of insignia|learners['’]?\s*achievements|"
    r"academic contributions|best social media influencer|senior research fellow|"
    r"m\.?l\.?i\.?sc|m\.?lib\.?i\.?sc|pgdca and ugc net|research scholar|"
    r"aligarh muslim university|table\s+of\s+content|paper\s+title\s+page\s+no|"
    r"compiler of \d+ academic book|author of .* academic book|editor of \d+ edited|"
    r"editorial board member|joining us at|join us at"
    r")",
    re.I,
)

ANSWER_RE = re.compile(r"^(?:Answer|Ans)\s*[:：\-]?\s*(.+)$", re.I)
EXPLANATION_RE = re.compile(r"^(?:Explanation|Solution|Exp)\s*[:：\-]?\s*(.*)$", re.I)
REFERENCE_RE = re.compile(r"^(?:Reference|Ref|Source)\s*[:：\-]?\s*(.*)$", re.I)
Q_NUM_PREFIX_RE = re.compile(r"^((?:\d{1,3})|IO|I0|1O|l0|lO)\s*[.)]\s+(.+)$")
OPT_LINE_RE = re.compile(r"^(?:([1-4Il])\s*[.,:)]\s+|\(([A-Da-d1-4])\)\s*|([A-Da-d])\)\s+)(.+)$")


def slugify(p: str) -> str:
    return re.sub(r"[^a-zA-Z0-9]+", "_", p).strip("_")


def clean_ocr_num(tok: str) -> Optional[int]:
    t = tok.upper().replace("O", "0").replace("I", "1").replace("L", "1")
    try:
        return int(t)
    except ValueError:
        return None


def parse_paper2_meta(pdf_path: str) -> Dict[str, Any]:
    norm = pdf_path.replace("\\", "/")
    parts = norm.split("/")
    cycle = parts[-2] if len(parts) >= 2 else "INSIGNIA"
    stem = os.path.splitext(os.path.basename(pdf_path))[0]
    title = stem.replace("._", " ").replace("_", " ").strip()
    slug = slugify(os.path.relpath(pdf_path, os.path.join("raw_data", "paper2"))[:-4])
    return {
        "id": f"p2_{slug.lower()}",
        "paper_type": "PAPER_2",
        "subject": "Library and Information Science",
        "title": title,
        "cycle": cycle,
        "exam_date": None,
        "shift": None,
        "source_file": norm,
        "ocr_dir": os.path.join(OCR_DIR, slug),
    }


def parse_answer_digit(raw: str) -> Optional[int]:
    s = raw.strip().upper()
    if not s:
        return None
    c = s[0]
    if c in ("1", "I", "L", "A"):
        return 1
    if c in ("2", "B"):
        return 2
    if c in ("3", "C"):
        return 3
    if c in ("4", "D"):
        return 4
    m = re.search(r"([1-4])", s)
    if m:
        return int(m.group(1))
    return None


def build_p2_structured(stem: str, pattern: str, sub_exam: Optional[str]) -> Optional[str]:
    data: Dict[str, Any] = {"pattern": pattern}
    if sub_exam:
        data["sub_exam"] = sub_exam
    if "\t" in stem and pattern == "MATCH_LIST":
        rows = [ln.split("\t") for ln in stem.splitlines() if "\t" in ln]
        if rows:
            data["columns"] = rows
    elif pattern == "STATEMENT_I_II":
        m1 = re.search(r"Statement\s*I\s*[:：]\s*(.*?)(?=Statement\s*II\s*[:：]|$)", stem, re.S | re.I)
        m2 = re.search(r"Statement\s*II\s*[:：]\s*(.*?)(?=In\s*(?:the\s*)?light\s*of|Choose\s*the|$)", stem, re.S | re.I)
        if m1 and m2:
            data["statement_1"] = re.sub(r"\s+", " ", m1.group(1)).strip()
            data["statement_2"] = re.sub(r"\s+", " ", m2.group(1)).strip()
    elif pattern == "ASSERTION_REASON":
        ma = re.search(r"Assertion\s*\(?A\)?\s*[:：]\s*(.*?)(?=Reason\s*\(?R\)?\s*[:：]|$)", stem, re.S | re.I)
        mr = re.search(r"Reason\s*\(?R\)?\s*[:：]\s*(.*?)(?=Choose\s*the|In\s*(?:the\s*)?light|$)", stem, re.S | re.I)
        if ma and mr:
            data["assertion"] = re.sub(r"\s+", " ", ma.group(1)).strip()
            data["reason"] = re.sub(r"\s+", " ", mr.group(1)).strip()
    elif pattern in ("MULTI_STATEMENT", "SEQUENCE"):
        items = re.findall(r"(?m)^\s*([A-E])\.\s+(.+?)(?=(?:\n\s*[A-E]\.\s)|(?:\n\s*Choose\s)|$)", stem, re.S)
        if items:
            data["items"] = [{"label": k, "text": re.sub(r"\s+", " ", v).strip()} for k, v in items]

    if len(data) == 1 and not sub_exam:
        return None
    return json.dumps(data, ensure_ascii=False)


def parse_ocr_pages_to_questions(meta: Dict[str, Any]) -> List[Dict[str, Any]]:
    ocr_dir = meta["ocr_dir"]
    txt_files = sorted(glob.glob(os.path.join(ocr_dir, "p*.txt")))
    all_lines: List[Tuple[int, str]] = []

    for tf in txt_files:
        pno = int(os.path.basename(tf)[1:5])
        with open(tf, "r", encoding="utf-8-sig") as f:
            raw_lines = f.read().splitlines()
        for ln in raw_lines:
            s = ln.replace("\ufeff", "").strip()
            if not s or NOISE_LINE_RE.match(s) or COVER_BIO_RE.search(s):
                continue
            # skip obvious cover-page / TOC lines on early pages
            if pno <= 3 and (
                re.match(r"^(?:BY|DR\.?|MR\.?|VOLUME|PART)\b", s, re.I)
                or re.match(r"^\d{1,2}\.\s+.*\t+\d{1,3}$", s)
            ):
                continue
            all_lines.append((pno, s))

    # Split into blocks terminated by Answer: lines, OR starting at a new question number after Answer:
    # Strategy: iterate lines, collecting Answer anchors, then parse each question segment!
    ans_indices = []
    for idx, (pno, s) in enumerate(all_lines):
        if ANSWER_RE.match(s):
            ans_indices.append(idx)

    questions: List[Dict[str, Any]] = []
    paper_id = meta["id"]
    current_sub_exam: Optional[str] = None
    prev_end = 0

    for a_i, ans_idx in enumerate(ans_indices):
        ans_line = all_lines[ans_idx][1]
        ans_m = ANSWER_RE.match(ans_line)
        correct_opt = parse_answer_digit(ans_m.group(1)) if ans_m else None

        # Collect explanation & reference after ans_idx up to the next question start
        next_ans_idx = ans_indices[a_i + 1] if a_i + 1 < len(ans_indices) else len(all_lines)
        exp_lines: List[str] = []
        ref_lines: List[str] = []
        next_q_start = next_ans_idx  # default if no clear q_start found

        mode = None
        for j in range(ans_idx + 1, next_ans_idx):
            _, line_txt = all_lines[j]
            if EXPLANATION_RE.match(line_txt):
                mode = "EXP"
                rest = EXPLANATION_RE.match(line_txt).group(1).strip()
                if rest:
                    exp_lines.append(rest)
                continue
            if REFERENCE_RE.match(line_txt):
                mode = "REF"
                rest = REFERENCE_RE.match(line_txt).group(1).strip()
                if rest:
                    ref_lines.append(rest)
                continue
            if re.match(r"^(?:UGC\s*NET|KVS|NVS|DSSSB|RPSC|SET|MPPSC|MH\s*SET|WB\s*SET|CUET|ISRO|DRDO)\b", line_txt, re.I) and len(line_txt) < 80:
                current_sub_exam = line_txt
                next_q_start = j + 1
                break
            qm = Q_NUM_PREFIX_RE.match(line_txt)
            if qm:
                qn = clean_ocr_num(qm.group(1))
                # Could it be a numbered step inside an explanation? Check if followed soon by options before next_ans_idx
                if qn is not None and (mode is None or qn >= 1):
                    # Verify remaining lines up to next_ans_idx contain at least 2 option-like lines or Answer is close
                    if mode is None or len(line_txt) > 12:
                        next_q_start = j
                        break
            if mode == "EXP":
                exp_lines.append(line_txt)
            elif mode == "REF":
                ref_lines.append(line_txt)
            else:
                # If no Explanation tag appeared after Answer:, the next line belongs to the next question!
                next_q_start = j
                break

        # Segment for THIS question is all_lines[prev_end : ans_idx]
        seg = all_lines[prev_end:ans_idx]
        prev_end = next_q_start

        if not seg:
            continue

        # Update sub_exam if header line sits at top of segment
        clean_seg: List[Tuple[int, str]] = []
        for pno, txt in seg:
            if re.match(r"^(?:UGC\s*NET|KVS|NVS|DSSSB|RPSC|SET|MPPSC|CUET|ISRO|DRDO)\b", txt, re.I) and len(txt) < 80:
                current_sub_exam = txt
                continue
            clean_seg.append((pno, txt))
        if not clean_seg:
            continue

        # Find the 4 options (1..4 or A..D) working backwards from end of clean_seg
        opt_hits: List[Tuple[int, int, str]] = []  # (seg_idx, opt_num, first_text)
        letter_map = {"A": 1, "B": 2, "C": 3, "D": 4}
        for si, (_, txt) in enumerate(clean_seg):
            om = OPT_LINE_RE.match(txt)
            if om:
                raw_lbl = (om.group(1) or om.group(2) or om.group(3) or "").upper()
                if raw_lbl in letter_map:
                    onum = letter_map[raw_lbl]
                elif raw_lbl in ("I", "L"):
                    onum = 1
                else:
                    onum = int(raw_lbl)
                opt_hits.append((si, onum, om.group(4).strip()))

        # Find last increasing 1->2->3->4 (or 2->3->4 if option 1 was wrapped/missing on prev page!)
        chosen_opts = None
        for k in range(len(opt_hits) - 3):
            if (
                opt_hits[k][1] == 1
                and opt_hits[k + 1][1] == 2
                and opt_hits[k + 2][1] == 3
                and opt_hits[k + 3][1] == 4
            ):
                chosen_opts = opt_hits[k : k + 4]

        if not chosen_opts:
            # Handle partial/merged inline options or skip broken OCR block
            joined = "\n".join(x[1] for x in clean_seg)
            m_inline = re.findall(r"(?:^|\s)([1-4])[.)]\s+(.+?)(?=(?:\s[2-4][.)]\s)|$)", joined, re.S)
            if len(m_inline) >= 4:
                opts_map = {int(n): re.sub(r"\s+", " ", t).strip() for n, t in m_inline[-4:]}
                if set(opts_map.keys()) == {1, 2, 3, 4}:
                    stem_raw = joined[: joined.find(m_inline[-4][0] + ".")].strip()
                    opt1, opt2, opt3, opt4 = opts_map[1], opts_map[2], opts_map[3], opts_map[4]
                else:
                    continue
            else:
                continue
        else:
            s0, s1, s2, s3 = [c[0] for c in chosen_opts]
            raw_stem_lines = [x[1] for x in clean_seg[:s0]]
            # Trim any trailing Explanation/Reference/Answer/Cover debris from previous question/pages!
            # Walk backwards to find the nearest question-number start (e.g., "1. ...") or discard above any Explanation:/Answer:
            cut_idx = 0
            for ri in range(len(raw_stem_lines) - 1, -1, -1):
                line_r = raw_stem_lines[ri]
                if EXPLANATION_RE.match(line_r) or REFERENCE_RE.match(line_r) or ANSWER_RE.match(line_r):
                    cut_idx = ri + 1
                    break
                if Q_NUM_PREFIX_RE.match(line_r):
                    # Check if this is a sub-question or the main question start
                    qm_r = Q_NUM_PREFIX_RE.match(line_r)
                    qn_r = clean_ocr_num(qm_r.group(1)) if qm_r else None
                    # Avoid stopping at sub-items like "1. First point" if a higher question number is 1-4 lines above
                    if qn_r is not None and not (qn_r in (1, 2, 3, 4) and ri > 0 and Q_NUM_PREFIX_RE.match(raw_stem_lines[ri - 1])):
                        cut_idx = ri
                        break
            stem_lines = raw_stem_lines[cut_idx:]
            stem_raw = "\n".join(stem_lines).strip()
            opt1 = re.sub(r"\s+", " ", " ".join([chosen_opts[0][2]] + [x[1] for x in clean_seg[s0 + 1 : s1]])).strip()
            opt2 = re.sub(r"\s+", " ", " ".join([chosen_opts[1][2]] + [x[1] for x in clean_seg[s1 + 1 : s2]])).strip()
            opt3 = re.sub(r"\s+", " ", " ".join([chosen_opts[2][2]] + [x[1] for x in clean_seg[s2 + 1 : s3]])).strip()
            opt4 = re.sub(r"\s+", " ", " ".join([chosen_opts[3][2]] + [x[1] for x in clean_seg[s3 + 1 :]])).strip()

        if not stem_raw or not (opt1 and opt2 and opt3 and opt4):
            continue

        # Strip leading question number from stem
        src_qnum = len(questions) + 1
        qm_stem = Q_NUM_PREFIX_RE.match(stem_raw.splitlines()[0])
        if qm_stem:
            parsed_n = clean_ocr_num(qm_stem.group(1))
            if parsed_n:
                src_qnum = parsed_n
            first_rest = qm_stem.group(2).strip()
            rest_lines = stem_raw.splitlines()[1:]
            stem_clean = "\n".join([first_rest] + rest_lines).strip()
        else:
            stem_clean = stem_raw

        seq_idx = len(questions) + 1
        pattern = detect_question_pattern(stem_clean)
        structured_json = build_p2_structured(stem_clean, pattern, current_sub_exam)
        topic_id, _ = classify_question("PAPER_2", stem_clean + " " + opt1 + " " + opt2 + " " + opt3 + " " + opt4, src_qnum)

        explanation = re.sub(r"\s+", " ", " ".join(exp_lines)).strip() if exp_lines else None
        ref_url = " ".join(ref_lines).strip() if ref_lines else None

        questions.append({
            "id": f"{paper_id}_q{seq_idx}",
            "paper_id": paper_id,
            "paper_type": "PAPER_2",
            "q_number": seq_idx,
            "question_pattern": pattern,
            "topic_id": topic_id,
            "subtopic": current_sub_exam,
            "passage_id": None,
            "question_stem": stem_clean,
            "structured_json": structured_json,
            "option_1": opt1,
            "option_2": opt2,
            "option_3": opt3,
            "option_4": opt4,
            "correct_option": correct_opt,
            "answer_source": "EXTRACTED" if correct_opt else None,
            "explanation": explanation,
            "reference_url": ref_url,
            "image_url": None,
            "difficulty": "MEDIUM",
            "source_page": clean_seg[0][0],
        })

    return questions


def main():
    conn = sqlite3.connect(DB_PATH)
    with open(os.path.join("scripts", "schema.sql"), "r", encoding="utf-8") as sf:
        conn.executescript(sf.read())

    pdfs = sorted(glob.glob(os.path.join("raw_data", "paper2", "**", "*.pdf"), recursive=True))
    print(f"Ingesting {len(pdfs)} Paper 2 OCR datasets...", flush=True)

    total_q = 0
    for idx, pdf_path in enumerate(pdfs, 1):
        meta = parse_paper2_meta(pdf_path)
        questions = parse_ocr_pages_to_questions(meta)
        has_key = 1 if any(q["correct_option"] is not None for q in questions) else 0

        conn.execute(
            """INSERT OR REPLACE INTO papers
               (id, paper_type, subject, title, cycle, exam_date, shift, source_file, total_questions, has_answer_key)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                meta["id"], meta["paper_type"], meta["subject"], meta["title"],
                meta["cycle"], meta["exam_date"], meta["shift"], meta["source_file"],
                len(questions), has_key,
            ),
        )
        conn.execute("DELETE FROM questions WHERE paper_id = ?", (meta["id"],))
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
        if idx % 10 == 0 or idx == len(pdfs):
            conn.commit()
            print(f"Paper 2 progress: {idx}/{len(pdfs)} PDFs, {total_q} questions", flush=True)

    conn.commit()
    conn.close()
    print(f"Paper 2 DONE: {len(pdfs)} PDFs, {total_q} questions", flush=True)


if __name__ == "__main__":
    main()
