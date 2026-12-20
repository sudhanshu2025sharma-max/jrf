import json
import re
import sqlite3

DB_PATH = "db/ugc_net.db"


def build_cell_tokens(table_rows):
    exact = set()
    parts = set()
    for row in table_rows:
        for cell in row:
            c = re.sub(r"\s+", " ", (cell or "")).strip()
            if not c:
                continue
            exact.add(c.lower())
            for w in c.split():
                parts.add(w.lower())
    return exact, parts


def is_table_line(line: str, exact: set, parts: set) -> bool:
    s = line.strip()
    low = s.lower()
    if not s:
        return True
    if low in exact:
        return True
    # Multi-line table header fragment (e.g. "Digitally-Dependent", "Population", "Ratio M : F")
    words = [w.lower() for w in s.split()]
    if len(words) <= 6 and all(w in parts for w in words):
        return True
    # Single table value like "24%", "-", "13 : 11", "820800", "A", "1"
    if re.fullmatch(r"[-–—]|(?:\d[\d,.\s:%/]*)|(?:[A-F])", s):
        return True
    return False


def strip_table_from_text(text: str, table_rows) -> str:
    if not text or not table_rows:
        return text
    exact, parts = build_cell_tokens(table_rows)
    lines = text.splitlines()

    # Find runs of >= 4 consecutive table lines and remove them
    out = []
    i = 0
    n = len(lines)
    while i < n:
        if is_table_line(lines[i], exact, parts):
            j = i
            while j < n and is_table_line(lines[j], exact, parts):
                j += 1
            run_len = sum(1 for k in range(i, j) if lines[k].strip())
            if run_len >= 4:
                # Skip this duplicated table block!
                i = j
                continue
        out.append(lines[i])
        i += 1

    cleaned = "\n".join(out)
    cleaned = re.sub(r"\n{3,}", "\n\n", cleaned).strip()
    return cleaned


def main():
    conn = sqlite3.connect(DB_PATH)

    # 1. Clean passages that have table_json
    p_rows = conn.execute("SELECT id, content_text, table_json FROM passages WHERE table_json IS NOT NULL").fetchall()
    p_upd = 0
    for pid, content_text, tjson in p_rows:
        try:
            tbl = json.loads(tjson)
        except Exception:
            continue
        cleaned = strip_table_from_text(content_text, tbl)
        if cleaned != content_text:
            conn.execute("UPDATE passages SET content_text = ? WHERE id = ?", (cleaned, pid))
            p_upd += 1

    # 2. Clean questions that have inline structured_json.table or linked passage table
    q_rows = conn.execute(
        """SELECT q.id, q.question_stem, q.structured_json, ps.table_json
           FROM questions q
           LEFT JOIN passages ps ON q.passage_id = ps.id
           WHERE q.structured_json LIKE '%"table"%' OR ps.table_json IS NOT NULL"""
    ).fetchall()
    q_upd = 0
    for qid, stem, sjson, ptjson in q_rows:
        tbl = None
        if sjson:
            try:
                so = json.loads(sjson)
                if isinstance(so.get("table"), list):
                    tbl = so["table"]
            except Exception:
                pass
        if not tbl and ptjson:
            try:
                tbl = json.loads(ptjson)
            except Exception:
                pass
        if not tbl:
            continue
        cleaned = strip_table_from_text(stem, tbl)
        if cleaned != stem:
            conn.execute("UPDATE questions SET question_stem = ? WHERE id = ?", (cleaned, qid))
            q_upd += 1

    conn.commit()
    # Print sample result
    sample = conn.execute(
        "SELECT question_stem FROM questions WHERE id = 'p1_2026_29_june_2026_evening_shift_q1'"
    ).fetchone()
    conn.close()
    print(f"Cleaned {p_upd} passages and {q_upd} DI question stems.")
    if sample:
        print("Sample cleaned stem:\n", sample[0])


if __name__ == "__main__":
    main()
