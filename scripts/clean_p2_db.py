import json
import re
import sqlite3
from topic_classifier import classify_question, detect_question_pattern

DB_PATH = "db/ugc_net.db"

COVER_STOP_RE = re.compile(
    r"(?:"
    r"table\s+of\s+content|paper\s+title\s+page\s+no|join\s+us\s+at|@imteyazulhaque|"
    r"best\s+social\s+media\s+influencer|academic\s+contributions|learners['’]?\s*achievements|"
    r"founder\s+of\s+insignia|passionate\s+educator|senior\s+research\s+fellow|"
    r"lis\s+exams|solved\s+papers|m\.?l\.?i\.?sc|m\.?lib\.?i\.?sc|pgdca\s+and\s+ugc\s+net|"
    r"editorial\s+board\s+member|compiler\s+of\s+\d+\s+academic|author\s+of\s+.*\s+academic|"
    r"editor\s+of\s+\d+\s+edited|aligarh\s+muslim\s+university"
    r")",
    re.I,
)

ANSWER_LINE_RE = re.compile(r"^\s*(?:Answer|Ans)\s*[:：\-]?\s*([1-4A-Da-dIl])\b.*$", re.I)
EXP_REF_RE = re.compile(r"^\s*(?:Explanation|Solution|Exp|Reference|Ref|Source)\s*[:：\-].*$", re.I)
Q_START_RE = re.compile(r"^\s*((?:\d{1,3})|IO|I0|1O|l0)\s*[.)]\s+(.+)$")


def clean_stem_text(stem: str) -> str:
    s = (stem or "").replace("\ufeff", "").strip()
    lines = [ln.strip() for ln in s.splitlines() if ln.strip()]
    if not lines:
        return ""

    # 1. If any Answer:, Explanation:, Reference:, or Cover/TOC line appears in stem, drop everything up to and including it
    cut = 0
    for i, ln in enumerate(lines):
        if ANSWER_LINE_RE.match(ln) or EXP_REF_RE.match(ln) or COVER_STOP_RE.search(ln):
            cut = i + 1
    if cut > 0:
        lines = lines[cut:]

    # 2. If a TOC line like "1. UGC NET ... 4" or "S.NO." still precedes the actual question number, trim to last clean Q-number start
    # Specifically, if line[0] looks like a leftover fragment or explanation continuation before a "NN. Question..." line:
    for i in range(len(lines) - 1, -1, -1):
        m = Q_START_RE.match(lines[i])
        if m:
            # Make sure it's not an inner list item like "1. ..." inside a multi-line question
            prev_is_list = i > 0 and Q_START_RE.match(lines[i - 1])
            is_statement_intro = i > 0 and re.search(r"(?:following|arrange|match|statements|consider|list)\s*[:：\-]?\s*$", lines[i - 1], re.I)
            if not prev_is_list and not is_statement_intro and i > 0:
                # Only cut if lines above look like leftover prose/URL/fragment rather than Reading Comprehension passage
                above = " ".join(lines[:i])
                if not re.search(r"read the following passage|based on your understanding|directions", above, re.I):
                    lines = lines[i:]
                break

    if not lines:
        return ""

    # Strip leading question number on the first line (e.g. "44. The word..." -> "The word...")
    m0 = Q_START_RE.match(lines[0])
    if m0:
        lines[0] = m0.group(2).strip()

    # Strip stray sub-exam header lines at top if repeated
    while len(lines) > 1 and re.match(r"^(?:UGC\s*NET|KVS|NVS|DSSSB|RPSC|SET|MPPSC|CUET|ISRO|DRDO)\b", lines[0], re.I) and len(lines[0]) < 80:
        lines.pop(0)

    return "\n".join(lines).strip()


def main():
    conn = sqlite3.connect(DB_PATH)
    rows = conn.execute(
        """SELECT id, q_number, question_stem, option_1, option_2, option_3, option_4, subtopic
           FROM questions WHERE paper_type = 'PAPER_2'"""
    ).fetchall()

    updated = 0
    for qid, qnum, stem, o1, o2, o3, o4, subtopic in rows:
        cleaned = clean_stem_text(stem)
        o1c = (o1 or "").replace("\ufeff", "").strip()
        o2c = (o2 or "").replace("\ufeff", "").strip()
        o3c = (o3 or "").replace("\ufeff", "").strip()
        o4c = (o4 or "").replace("\ufeff", "").strip()

        if cleaned != stem or o1c != o1 or o2c != o2 or o3c != o3 or o4c != o4:
            if not cleaned:
                # Unrecoverable fragment (only cover/answer text with no question body) -> delete
                conn.execute("DELETE FROM questions WHERE id = ?", (qid,))
                updated += 1
                continue
            pattern = detect_question_pattern(cleaned)
            topic_id, _ = classify_question("PAPER_2", f"{cleaned} {o1c} {o2c} {o3c} {o4c}", qnum)
            conn.execute(
                """UPDATE questions
                   SET question_stem = ?, option_1 = ?, option_2 = ?, option_3 = ?, option_4 = ?,
                       question_pattern = ?, topic_id = ?
                   WHERE id = ?""",
                (cleaned, o1c, o2c, o3c, o4c, pattern, topic_id, qid),
            )
            updated += 1

    # Re-sync paper total_questions counts
    conn.execute(
        """UPDATE papers SET total_questions = (
             SELECT COUNT(*) FROM questions q WHERE q.paper_id = papers.id
           )"""
    )
    conn.commit()

    # Verify remaining suspicious rows
    left = conn.execute(
        """SELECT COUNT(*) FROM questions
           WHERE paper_type='PAPER_2'
             AND (lower(question_stem) LIKE '%solved papers%'
                  OR lower(question_stem) LIKE '%passionate educator%'
                  OR lower(question_stem) LIKE '%table of content%'
                  OR question_stem LIKE '%Answer:%'
                  OR question_stem LIKE '%Explanation:%')"""
    ).fetchone()[0]
    totals = conn.execute(
        "SELECT paper_type, COUNT(*), SUM(CASE WHEN correct_option IS NOT NULL THEN 1 ELSE 0 END) FROM questions GROUP BY paper_type"
    ).fetchall()
    conn.close()
    print(f"Cleaned/updated {updated} Paper 2 rows. Remaining suspicious stems: {left}")
    print("Updated DB totals:", totals)


if __name__ == "__main__":
    main()
