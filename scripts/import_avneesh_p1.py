import json
import os
import re
import sqlite3
import sys

sys.path.insert(0, os.path.dirname(__file__))
from topic_classifier import detect_question_pattern
from ingest_paper2 import build_p2_structured

DB_PATH = os.path.join("db", "ugc_net.db")
CACHE_PATH = os.path.join("raw_cache", "avneesh_p1_959.json")

TOPICS_10 = {
    1: ("av_01_dikw", "01. Data, Information, Knowledge and Wisdom", "Data, Information, Knowledge and Wisdom"),
    2: ("av_02_lifecycle", "02. Information Life Cycle (Generation to Dissemination)", "Information Life Cycle - Generation, Collection, Storage and Dissemination"),
    3: ("av_03_role_info", "03. Role of Information in Development", "Role of Information in Planning, Management, Socio-economic, Cultural, Educational and Technological Development"),
    4: ("av_04_info_society", "04. Information Science, Info & Knowledge Society", "Information Science - Relationship with Other Subjects, Information Society and Knowledge Society"),
    5: ("av_05_communication", "05. Communication Theories, Models & Scholarly Trends", "Communication - Concept, Types, Theories, Models, Channels and Barriers; Trends in Scholarly Communication"),
    6: ("av_06_info_industry", "06. Information Industry (Generators & Intermediaries)", "Information Industry - Generators, Providers and Intermediaries"),
    7: ("av_07_ipr_legal", "07. IPR & Legal Issues (Conventions, Treaties & Laws)", "IPR and Legal Issues - Categories, Conventions, Treaties, Laws"),
    8: ("av_08_plagiarism", "08. Plagiarism: Concept and Types", "Plagiarism: Concept and Types"),
    9: ("av_09_rti_it_act", "09. Right to Information Act (RTI) & IT Act", "Right to Information Act (RTI); Information Technology Act"),
    10: ("av_10_nkc_nml", "10. National Knowledge Commission & NML", "National Knowledge Commission; National Mission on Libraries"),
}

KEYWORD_OVERRIDES = [
    (8, re.compile(r"\b(?:plagiaris|anti-plagiarism|urkund|turnitin|drillbit|ithenticate|ugc.*promotion of academic integrity|self-plagiarism|similarity\s+index)\b", re.I)),
    (9, re.compile(r"\b(?:right to information|rti\s*act|rti\b|2005.*information|public information officer|cpio|information technology act|it\s*act|2000.*cyber|section\s*66|digital signature)\b", re.I)),
    (10, re.compile(r"\b(?:national knowledge commission|\bnkc\b|sam pitroda|national mission on libraries|\bnml\b)\b", re.I)),
    (7, re.compile(r"\b(?:wipo|trips|berne\s+convention|paris\s+convention|madrid|copyright|patent|trademark|geographical indication|intellectual property|\bipr\b|fair\s+use|copyleft|creative commons| Marrakesh|rome convention|patent law treaty)\b", re.I)),
    (5, re.compile(r"\b(?:shannon|weaver|lasswell|schramm|berlo|gerbner|newcomb|dance.*helical|kincaid|barnlund|communication|noise|feedback|encoding|decoding|scholarly communication|invisible college|grapevine|medium is the message|global village|kinesics|proxemics|chronemics|haptics|semantics|semiotics)\b", re.I)),
    (6, re.compile(r"\b(?:information\s+industry|information\s+intermediar|information\s+broker|gatekeeper|data\s+vendor|database\s+vendor|aggregator|clearing\s*house|dial-?up|dialog|lexisnexis|ebsco|proquest)\b", re.I)),
    (2, re.compile(r"\b(?:life\s+cycle|generation.*collection.*storage|dissemination|information\s+transfer\s+cycle|repackaging|condensation|consolidation)\b", re.I)),
    (3, re.compile(r"\b(?:planning|management|decision\s*making|socio-economic|cultural\s+development|technological\s+development|yovits)\b", re.I)),
    (4, re.compile(r"\b(?:information\s+society|knowledge\s+society|post-?industrial|daniel\s+bell|alvin\s+toffler|third\s+wave|machlup|porat|informatics|library\s+economy|schrettinger|relationship.*subject)\b", re.I)),
    (1, re.compile(r"\b(?:dikw|ackoff|harlan\s+cleveland|wisdom|raw\s+data|data\s+to\s+wisdom|knowledge\s+management|tacit\s+knowledge|explicit\s+knowledge|polanyi|nonaka|takeuchi|zettabyte|bit\s+and\s+byte|shannon.*entropy)\b", re.I)),
]


def refine_topic_num(item: dict) -> int:
    txt = f"{item.get('question_stem', '')} {' '.join(str(x) for x in (item.get('options') or []))} {item.get('explanation') or ''}"
    for t_num, pat in KEYWORD_OVERRIDES:
        if pat.search(txt):
            return t_num
    try:
        raw_t = int(item.get("topic_num") or 1)
        if 1 <= raw_t <= 10:
            return raw_t
    except Exception:
        pass
    return 1


def letter_to_num(val) -> int | None:
    if val is None:
        return None
    s = str(val).strip().lower()
    return {"a": 1, "b": 2, "c": 3, "d": 4, "1": 1, "2": 2, "3": 3, "4": 4}.get(s)


def main():
    if not os.path.exists(CACHE_PATH):
        raise FileNotFoundError(f"Missing extracted JSON: {CACHE_PATH}")

    with open(CACHE_PATH, "r", encoding="utf-8") as f:
        items = json.load(f)

    # Group sequentially into the 10 chapter/subtopic papers
    grouped: dict[int, list[dict]] = {k: [] for k in TOPICS_10}
    skipped = []
    for it in sorted(items, key=lambda x: int(x.get("q_number") or 0)):
        qn = int(it.get("q_number") or 0)
        stem = str(it.get("question_stem") or "").strip()
        opts = []
        raw_opts = [str(o).strip() for o in (it.get("options") or [])]
        # Strip (a)/(b)/(c)/(d) prefix only when safe — never strip "(A)" from "(A) and (D) are correct" or "(A)-(iii)"
        for o in raw_opts:
            if not re.match(r"^\([A-D]\)\s*(?:and\b|only\b|is\b|are\b|,|-|\()", o):
                o = re.sub(r"^(?:\([a-d1-4]\)|[a-d1-4][.)])\s+", "", o)
            if o:
                opts.append(o)
        if qn < 1 or not stem or len(opts) < 4:
            skipped.append(qn)
            continue
        t_num = refine_topic_num(it)
        grouped[t_num].append({
            "q_number": qn,
            "stem": stem,
            "options": opts[:4],
            "correct_option": letter_to_num(it.get("correct_letter")),
            "explanation": str(it.get("explanation")).strip() if it.get("explanation") else None,
            "source_page": int(it.get("_src_page") or 4),
        })

    conn = sqlite3.connect(DB_PATH)
    conn.execute("PRAGMA foreign_keys = ON;")

    # Clean any earlier Avneesh Part 1 papers
    old_ids = [r[0] for r in conn.execute("SELECT id FROM papers WHERE id LIKE 'p2_avneesh_u1_%' OR id = 'p2_imp_avneesh_kumar_objective_part_1_information_communication_ocr'").fetchall()]
    for oid in old_ids:
        conn.execute("DELETE FROM questions WHERE paper_id = ?", (oid,))
        conn.execute("DELETE FROM passages WHERE paper_id = ?", (oid,))
        conn.execute("DELETE FROM papers WHERE id = ?", (oid,))

    total_inserted = 0
    total_keyed = 0
    total_explained = 0

    for t_num in sorted(TOPICS_10):
        slug, paper_title, full_subtopic = TOPICS_10[t_num]
        q_list = grouped[t_num]
        if not q_list:
            continue
        paper_id = f"p2_avneesh_u1_{slug}"
        keyed_cnt = sum(1 for q in q_list if q["correct_option"] is not None)
        exp_cnt = sum(1 for q in q_list if q["explanation"])

        conn.execute(
            """INSERT OR REPLACE INTO papers
               (id, paper_type, subject, title, cycle, exam_date, shift, source_file, total_questions, has_answer_key)
               VALUES (?, 'PAPER_2', 'Library and Information Science', ?, 'Avneesh Kumar - Unit 1', '2024-01-01', NULL, 'Part 1 Information Communication_OCR.pdf', ?, ?)""",
            (paper_id, paper_title, len(q_list), 1 if keyed_cnt > 0 else 0),
        )

        rows = []
        for q in q_list:
            qn = q["q_number"]
            stem = q["stem"]
            pattern = detect_question_pattern(stem)
            structured = build_p2_structured(stem, pattern, paper_title)
            rows.append({
                "id": f"{paper_id}_q{qn}",
                "paper_id": paper_id,
                "paper_type": "PAPER_2",
                "q_number": qn,
                "question_pattern": pattern,
                "topic_id": "p2_u1",
                "subtopic": full_subtopic,
                "passage_id": None,
                "question_stem": stem,
                "structured_json": structured,
                "option_1": q["options"][0],
                "option_2": q["options"][1],
                "option_3": q["options"][2],
                "option_4": q["options"][3],
                "correct_option": q["correct_option"],
                "answer_source": "AVNEESH_KUMAR_BOOK" if q["correct_option"] else None,
                "explanation": q["explanation"],
                "reference_url": None,
                "image_url": None,
                "difficulty": "MEDIUM",
                "source_page": q["source_page"],
            })

        conn.executemany(
            """INSERT OR REPLACE INTO questions
               (id, paper_id, paper_type, q_number, question_pattern, topic_id, subtopic, passage_id,
                question_stem, structured_json, option_1, option_2, option_3, option_4,
                correct_option, answer_source, explanation, reference_url, image_url, difficulty, source_page)
               VALUES
               (:id, :paper_id, :paper_type, :q_number, :question_pattern, :topic_id, :subtopic, :passage_id,
                :question_stem, :structured_json, :option_1, :option_2, :option_3, :option_4,
                :correct_option, :answer_source, :explanation, :reference_url, :image_url, :difficulty, :source_page)""",
            rows,
        )
        total_inserted += len(rows)
        total_keyed += keyed_cnt
        total_explained += exp_cnt
        print(f"  {paper_title}: {len(rows)} Qs | keyed={keyed_cnt} | notes={exp_cnt}")

    conn.commit()
    conn.close()
    print(f"\nDONE -> Inserted {total_inserted} sequential questions ({total_keyed} keyed, {total_explained} with explanations) across 10 topic papers! Skipped={skipped}")


if __name__ == "__main__":
    main()
