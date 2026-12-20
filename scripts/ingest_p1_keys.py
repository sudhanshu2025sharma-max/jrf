import glob
import os
import re
import sqlite3
import fitz

DB_PATH = os.path.join("db", "ugc_net.db")
KEYS_DIR = "UGC NET Answer Keys"


def normalize_title(s: str) -> str:
    s = re.sub(r"_Answerkey\.pdf$", "", s, flags=re.I)
    s = re.sub(r"\s*-\s*UGC NET Paper\s*1$", "", s, flags=re.I)
    return re.sub(r"[^a-z0-9]+", " ", s.lower()).strip()


def parse_key_pdf(pdf_path: str):
    doc = fitz.open(pdf_path)
    text = "\n".join(page.get_text("text") for page in doc)
    # Remove header/footer lines
    lines = [
        ln.strip()
        for ln in text.splitlines()
        if ln.strip()
        and not ln.strip().lower().startswith(("get in touch", "human peritus", "call:", "ugc net paper", "held on", "options are numbered", "q.no", "q. no", "answer"))
        and "cycle" not in ln.strip().lower()
    ]
    # Pair consecutive question number + answer token
    pairs = {}
    tokens = []
    for ln in lines:
        # Handle "1 (2)" or separate lines "1" then "(2)"
        for m in re.finditer(r"(\d{1,2})\s+\(([1-4])\)", ln):
            pairs[int(m.group(1))] = int(m.group(2))
        tokens.append(ln)

    if len(pairs) < 40:
        # Sequential token scan: number 1..50 followed by (1)..(4) or Dropped
        i = 0
        while i < len(tokens) - 1:
            t = tokens[i]
            if re.fullmatch(r"\d{1,2}", t):
                qn = int(t)
                nxt = tokens[i + 1]
                m_opt = re.match(r"^\(?([1-4A-Da-d])\)?$", nxt)
                if 1 <= qn <= 50 and m_opt:
                    raw = m_opt.group(1).upper()
                    val = {"A": 1, "B": 2, "C": 3, "D": 4}.get(raw) or int(raw)
                    pairs[qn] = val
                    i += 2
                    continue
                elif 1 <= qn <= 50 and re.search(r"drop|cancel|bonus|all", nxt, re.I):
                    i += 2
                    continue
            i += 1
    return pairs


def main():
    conn = sqlite3.connect(DB_PATH)
    p1_rows = conn.execute("SELECT id, title FROM papers WHERE paper_type = 'PAPER_1'").fetchall()
    title_to_id = {normalize_title(title): pid for pid, title in p1_rows}

    key_files = sorted(glob.glob(os.path.join(KEYS_DIR, "*.pdf")))
    print(f"Found {len(key_files)} Paper 1 answer key PDFs", flush=True)

    matched_papers = 0
    total_updated = 0
    unmatched = []

    for kf in key_files:
        norm = normalize_title(os.path.basename(kf))
        pid = title_to_id.get(norm)
        if not pid:
            unmatched.append(os.path.basename(kf))
            continue

        pairs = parse_key_pdf(kf)
        if not pairs:
            print(f"[WARN] No keys parsed from {os.path.basename(kf)}")
            continue

        for qn, opt in pairs.items():
            cur = conn.execute(
                "UPDATE questions SET correct_option = ?, answer_source = 'OFFICIAL_KEY' WHERE paper_id = ? AND q_number = ?",
                (opt, pid, qn),
            )
            total_updated += cur.rowcount

        conn.execute("UPDATE papers SET has_answer_key = 1 WHERE id = ?", (pid,))
        matched_papers += 1

    conn.commit()
    summary = conn.execute(
        "SELECT paper_type, COUNT(*), SUM(CASE WHEN correct_option IS NOT NULL THEN 1 ELSE 0 END) FROM questions GROUP BY paper_type"
    ).fetchall()
    conn.close()

    print(f"Matched {matched_papers}/{len(key_files)} key PDFs, updated {total_updated} Paper 1 questions!", flush=True)
    if unmatched:
        print(f"Unmatched ({len(unmatched)}):", unmatched[:10], flush=True)
    print("DB Totals (paper_type, total, keyed):", summary, flush=True)


if __name__ == "__main__":
    main()
