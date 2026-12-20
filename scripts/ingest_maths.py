import glob
import os
import re
import sqlite3
import fitz

from topic_classifier import detect_question_pattern

DB_PATH = os.path.join("db", "ugc_net.db")
MATHS_DIR = "Maths"

NOISE_PATTERNS = [
    re.compile(r"^Page\s*\|\s*\d+.*$", re.I),
    re.compile(r"^Subscribe\s+Youtube.*$", re.I),
    re.compile(r"^Download\s+Winners\s+App.*$", re.I),
    re.compile(r"^Contact\s+Number.*$", re.I),
    re.compile(r"^https?://\S+$", re.I),
    re.compile(r"^Sol\.?\s*:-?\s*$", re.I),
]


def clean_topic_name(filename: str) -> str:
    stem = os.path.splitext(os.path.basename(filename))[0]
    name = re.sub(r"^Maths\s+Foundation\s+Arithmetic\s+", "", stem, flags=re.I)
    name = re.sub(r"\s+Revision\s*(Sheet)?$", "", name, flags=re.I)
    return re.sub(r"\s+", " ", name).strip() or stem


def parse_maths_pdf(pdf_path: str):
    topic_label = clean_topic_name(pdf_path)
    slug = re.sub(r"[^a-z0-9]+", "_", topic_label.lower()).strip("_")
    paper_id = f"p1_maths_{slug}"
    doc = fitz.open(pdf_path)

    raw_lines = []
    for pno, page in enumerate(doc):
        txt = page.get_text("text")
        for ln in txt.splitlines():
            s = ln.strip()
            if not s:
                continue
            if any(pat.match(s) for pat in NOISE_PATTERNS):
                continue
            # skip standalone topic footer like "Percentage" or "Ratio & Proportion" or "."
            if s in (".", topic_label, "Percentage", "Ratio & Proportion"):
                continue
            raw_lines.append((pno + 1, s))

    q_re = re.compile(r"^(\d{1,3})\.\s+(.+)$")
    events = []
    expected_q = 1
    for idx, (pno, s) in enumerate(raw_lines):
        qm = q_re.match(s)
        if qm:
            qn = int(qm.group(1))
            if expected_q <= qn <= expected_q + 3:
                expected_q = qn + 1
                events.append((idx, qn, pno, qm.group(2).strip()))

    questions = []
    for ei, (start_idx, qn, src_page, first_rest) in enumerate(events):
        end_idx = events[ei + 1][0] if ei + 1 < len(events) else len(raw_lines)
        block_lines = [first_rest] + [raw_lines[k][1] for k in range(start_idx + 1, end_idx)]
        full_block = "\n".join(block_lines).strip()

        # Find options (a) ... (b) ... (c) ... (d) ...
        opt_matches = list(re.finditer(r"(?:^|\s)\(([a-dA-D])\)\s*", full_block))
        chosen = None
        for i in range(len(opt_matches) - 3):
            seq = [opt_matches[i + k].group(1).lower() for k in range(4)]
            if seq == ["a", "b", "c", "d"]:
                chosen = opt_matches[i : i + 4]
        if not chosen:
            continue

        stem = full_block[: chosen[0].start()].strip()
        opt1 = re.sub(r"\s+", " ", full_block[chosen[0].end() : chosen[1].start()]).strip()
        opt2 = re.sub(r"\s+", " ", full_block[chosen[1].end() : chosen[2].start()]).strip()
        opt3 = re.sub(r"\s+", " ", full_block[chosen[2].end() : chosen[3].start()]).strip()
        opt4 = re.sub(r"\s+", " ", full_block[chosen[3].end() :]).strip()

        # Extract exam source tag if present on last line of stem (e.g., "RRB NTPC ... Shift-III" or "SSC CGL ...")
        sub_exam = None
        stem_lines = stem.splitlines()
        if len(stem_lines) >= 2 and re.search(r"\b(SSC|RRB|NTPC|CHSL|CGL|CPO|MP\s|UP\s|Selection\s+Post|ALP|RPF)\b", stem_lines[-1], re.I):
            sub_exam = stem_lines[-1].strip()
            stem = "\n".join(stem_lines[:-1]).strip()

        subtopic = f"Maths · {topic_label}" + (f" ({sub_exam})" if sub_exam else "")
        pattern = detect_question_pattern(stem)
        questions.append({
            "id": f"{paper_id}_q{qn}",
            "paper_id": paper_id,
            "paper_type": "PAPER_1",
            "q_number": qn,
            "question_pattern": pattern,
            "topic_id": "p1_u5",
            "subtopic": subtopic,
            "passage_id": None,
            "question_stem": re.sub(r"\s+", " ", stem).strip(),
            "structured_json": None,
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
            "source_page": src_page,
        })

    meta = {
        "id": paper_id,
        "paper_type": "PAPER_1",
        "subject": "Mathematical Reasoning and Aptitude",
        "title": f"Maths Topic: {topic_label}",
        "cycle": "Maths Topic-Wise",
        "exam_date": None,
        "shift": topic_label,
        "source_file": pdf_path.replace("\\", "/"),
        "total_questions": len(questions),
        "has_answer_key": 0,
    }
    return meta, questions


def main():
    if not os.path.isdir(MATHS_DIR):
        print(f"No '{MATHS_DIR}' folder found.")
        return
    pdfs = sorted(glob.glob(os.path.join(MATHS_DIR, "**", "*.pdf"), recursive=True))
    print(f"Found {len(pdfs)} Maths topic PDFs", flush=True)

    conn = sqlite3.connect(DB_PATH)
    total_q = 0
    for pdf_path in pdfs:
        meta, questions = parse_maths_pdf(pdf_path)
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
        print(f"  {meta['title']}: {len(questions)} questions ingested", flush=True)

    conn.commit()
    conn.close()
    print(f"Maths ingestion DONE: {len(pdfs)} topic PDFs, {total_q} questions", flush=True)


if __name__ == "__main__":
    main()
