import argparse
import json
import re
import sqlite3
import sys

sys.path.insert(0, "scripts")
from topic_classifier import detect_question_pattern
from ingest_paper2 import build_p2_structured

DB_PATH = "db/ugc_net.db"


def split_codes_options(codes_str: str) -> list[str] | None:
    """Extract 4 clean options from a swallowed 'Codes: ...' string."""
    s = re.sub(r"^\s*(?:Codes|Options)\s*[:：]?\s*", "", codes_str.strip(), flags=re.I)
    # Remove table column headers like "(A) (B) (C) (D)" or "(a) (b) (c) (d)" or "PQRS" or "a b c d"
    s = re.sub(r"^(?:\([A-Da-d]\)\s*){4}", "", s).strip()
    s = re.sub(r"^(?:[PQRS]\s*){4}", "", s).strip()
    s = re.sub(r"^[a-d]\s+[b-d]\s+[c-d]\s+d\s+", "", s).strip()

    # Strategy 1: Try strict uppercase (A)-(D), then mixed case (A)-(d) dots/parens
    for pat in [
        r"(?:^|\s)\(([A-D])\)\s+",
        r"(?:^|\s)([A-D])\.\s+",
        r"(?:^|\s)([A-Da-d])\.\s+",
        r"(?:^|\s)\(([1-4])\)\s+",
        r"(?:^|\s)\(([a-d])\)\s+",
    ]:
        parts = re.split(pat, s)
        if len(parts) >= 9:
            mapped = {}
            for i in range(1, len(parts) - 1, 2):
                lbl = parts[i].upper()
                idx = {"A": 1, "B": 2, "C": 3, "D": 4, "1": 1, "2": 2, "3": 3, "4": 4}.get(lbl)
                if idx and idx not in mapped:
                    mapped[idx] = re.sub(r"\s+", " ", parts[i + 1]).strip(" ;,")
            if len(mapped) == 4 and all(mapped[k] for k in (1, 2, 3, 4)):
                return [mapped[1], mapped[2], mapped[3], mapped[4]]

    # Mixed case parens (e.g. "(A) ... (B) ... (c) ... (D) ...") ONLY when no "Options (a)" text
    if not re.search(r"options?\s*\([a-d]\)", s, re.I):
        parts = re.split(r"(?:^|\s)\(([A-Da-d])\)\s+", s)
        if len(parts) >= 9:
            mapped = {}
            for i in range(1, len(parts) - 1, 2):
                idx = {"A": 1, "B": 2, "C": 3, "D": 4}.get(parts[i].upper())
                if idx and idx not in mapped:
                    mapped[idx] = re.sub(r"\s+", " ", parts[i + 1]).strip(" ;,")
            if len(mapped) == 4 and all(mapped[k] for k in (1, 2, 3, 4)):
                return [mapped[1], mapped[2], mapped[3], mapped[4]]

    # Strategy 1b: Explicit (B), (C), (D) with unmarked (A) at the start
    mbcd = re.match(r"^(.+?)\s+(?:\(([Bb])\)|([Bb])\.)\s+(.+?)\s+(?:\(([Cc])\)|([Cc])\.)\s+(.+?)\s+(?:\(([Dd])\)|([Dd])\.)\s+(.+)$", s)
    if mbcd:
        cand = [mbcd.group(1), mbcd.group(4), mbcd.group(7), mbcd.group(10)]
        cand = [re.sub(r"\s+", " ", c).strip(" ;,") for c in cand]
        if all(cand):
            return cand

    # Strategy 2: Roman-numeral / digit tuple chunking (even when 1-2 OCR labels like (B)/(C)/(D) were dropped)
    tag_chunks = re.split(r"(?:^|\s)\(?([A-Da-d])\)?(?:\s+|\.)", s)
    raw_chunks = [c.strip() for i, c in enumerate(tag_chunks) if i % 2 == 0 and c.strip()]
    if 1 <= len(raw_chunks) <= 4:
        expanded = []
        for ch in raw_chunks:
            toks = re.findall(r"\(?[ivIV1-4l]{1,3}\)?", ch)
            if len(toks) >= 10:
                step = max(3, len(toks) // (4 - len(expanded) if len(expanded) < 4 else 1))
                for k in range(0, len(toks), step):
                    if len(expanded) < 3:
                        expanded.append(" ".join(toks[k : k + step]))
                    else:
                        expanded.append(" ".join(toks[k:]))
                        break
            elif 6 <= len(toks) <= 9 and len(raw_chunks) < 4:
                mid = 4 if len(toks) == 8 else len(toks) // 2
                expanded.append(" ".join(toks[:mid]))
                expanded.append(" ".join(toks[mid:]))
            elif toks:
                expanded.append(" ".join(toks))
        if len(expanded) == 4 and all(expanded):
            return expanded

    s_nolbl = re.sub(r"(?:^|\s)\(?[A-Da-d]\)?(?:\s+|\.)", " ", s).strip()
    groups = re.findall(r"(?:\(?[ivIV1-4l]{1,3}\)?[\s,;/-]+){3}\(?[ivIV1-4l]{1,3}\)?", s_nolbl)
    if len(groups) == 4:
        return [re.sub(r"\s+", " ", g).strip() for g in groups]

    # Strategy 3: 4 compact "a-x, b-y, c-z, d-w" or "b-3, c-2, d-1" groups without outer labels
    pairs_4 = re.findall(r"(?:a\s*[-–]\s*(?:[ivIV1-4]{1,3}|[a-dA-D])[\s,;]*b\s*[-–]\s*(?:[ivIV1-4]{1,3}|[a-dA-D])[\s,;]*c\s*[-–]\s*(?:[ivIV1-4]{1,3}|[a-dA-D])[\s,;]*d\s*[-–]\s*(?:[ivIV1-4]{1,3}|[a-dA-D]))", s_nolbl, re.I)
    if len(pairs_4) == 4:
        return [re.sub(r"\s+", " ", p).strip(" ,;") for p in pairs_4]
    pairs_3 = re.findall(r"(?:b\s*[-–]\s*\d[\s,;]*c\s*[-–]\s*\d[\s,;]*d\s*[-–]\s*\d)", s_nolbl, re.I)
    if len(pairs_3) == 4:
        return [re.sub(r"\s+", " ", p).strip(" ,;") for p in pairs_3]

    return None


def repair_swallowed_match_row(stem: str, o1: str, o2: str, o3: str, o4: str) -> tuple[str, list[str], str] | None:
    """Recover clean stem + Match-List table + 4 options when List items were swallowed as O1..O4."""
    # Case A: Shifted left-column items inside O1..O4 (a./b./c./d. OR P./Q./R./S.)
    m_stem_tail = re.search(r"\n\s*([aAPp]\.|1\.|i\.|\(a\)|\(1\))\s+([^\n]+)$", stem.strip())
    m1 = re.search(r"^(.+?)\s+([bBQq]\.|\(b\))\s+(.+)$", o1.strip())
    m2 = re.search(r"^(.+?)\s+([cCRr]\.|\(c\))\s+(.+)$", o2.strip())
    m3 = re.search(r"^(.+?)\s+([dDSs]\.|\(d\))\s+(.+)$", o3.strip())
    if m_stem_tail and m1 and m2 and m3:
        m4 = re.search(r"^(.+?)(?:,|\s)+(?:Codes\s*:\s*(.*)|([A-Z0-9\s,;-]*\bB\.\s*[a-d]-\d.*))$", o4.strip(), re.I)
        if m4:
            right_4 = m4.group(1).strip(" ,;")
            codes_raw = (m4.group(2) or m4.group(3) or "").strip()
            pairs = [
                (f"{m_stem_tail.group(1)} {m_stem_tail.group(2).strip()}", f"1. {m1.group(1).strip()}"),
                (f"{m1.group(2)} {m1.group(3).strip()}", f"2. {m2.group(1).strip()}"),
                (f"{m2.group(2)} {m2.group(3).strip()}", f"3. {m3.group(1).strip()}"),
                (f"{m3.group(2)} {m3.group(3).strip()}", f"4. {right_4}"),
            ]
            base_intro = stem[: m_stem_tail.start()].strip()
            new_stem = (base_intro + "\n" if base_intro else "") + ("List-I\tList-II\n" if "list-i" not in base_intro.lower() else "") + "\n".join(f"{l}\t{r}" for l, r in pairs) + "\nCodes:"
            opts = split_codes_options(codes_raw)
            if not opts:
                mb = re.search(r"\bB\.\s*([^\n]+?)(?=\s*\bC\.|\s*$)", codes_raw)
                mc = re.search(r"\bC\.\s*([^\n]+?)(?=\s*\bD\.|\s*$)", codes_raw)
                pre_b = re.sub(r"^IJN\s*", "a-4, b-2, ", codes_raw[: mb.start()].strip(" ,;")) if mb else codes_raw
                if mb and mc:
                    opts = [
                        pre_b or "Option (A)",
                        mb.group(1).strip(" ,;"),
                        mc.group(1).strip(" ,;"),
                        "Option (D) [truncated in source scan]",
                    ]
            if opts:
                return new_stem, opts, "MATCH_LIST"

    # Case B: O4 contains 'Codes:' + 4 options (or partial codes), while O1, O2, O3, O4_head are 4 rows!
    cm = re.search(r"\s+Codes\s*[:：]\s*(.*)$", o4.strip(), re.I)
    if not cm:
        return None
    row4 = o4[: cm.start()].strip()
    codes_raw = cm.group(1).strip()
    opts = split_codes_options(codes_raw) if codes_raw else None
    if not opts:
        # Still rescue the Match-List table cleanly out of O1..O4 and preserve partial code labels if present
        cleaned_c = re.sub(r"^(?:\([A-Da-d]\)\s*){4}|^(?:[PQRS]\s*){4}|^[a-d]\s+[b-d]\s+[c-d]\s+d\s+", "", codes_raw).strip()
        toks = re.findall(r"\(?[ivIV1-4l]{1,3}\)?", cleaned_c)
        if len(toks) >= 8:
            # Slice into 4 balanced tuples
            sz = max(2, len(toks) // 4)
            opts = [
                " ".join(toks[0:sz]),
                " ".join(toks[sz : 2 * sz]),
                " ".join(toks[2 * sz : 3 * sz]),
                " ".join(toks[3 * sz :]) or "Option (D)",
            ]
        else:
            # Extract whatever (A)/(B)/(C)/(D) tags exist
            parts = re.split(r"(?:^|\s)\(?([A-D])\)?(?:\s+|\.)", cleaned_c)
            found = {}
            for i in range(1, len(parts) - 1, 2):
                idx = {"A": 1, "B": 2, "C": 3, "D": 4}.get(parts[i].upper())
                if idx and parts[i + 1].strip():
                    found[idx] = re.sub(r"\s+", " ", parts[i + 1]).strip(" ;,")
            opts = [found.get(k) or f"Option ({'ABCD'[k-1]}) [codes cropped in scan]" for k in (1, 2, 3, 4)]

    rows4 = [o1.strip(), o2.strip(), o3.strip(), row4]
    # Check if rows4 are List-I / List-II pairs (e.g. 'Koha i. Lucene...' or 'UDC 1. H. E. Bliss' or '(i)...' or 'ProQuest (i) WorldShare')
    formatted_rows = []
    is_match = bool(re.search(r"match\s+the\s+follow|list[\s\-]*i\b", stem, re.I))
    labels_l = ["(a)", "(b)", "(c)", "(d)"]
    for ri, rw in enumerate(rows4):
        rm = re.match(r"^(.+?)\s+(\(?[iIvV1-4]{1,3}\)|[iIvV1-4]{1,3}\.)\s+(.+)$", rw)
        if rm:
            formatted_rows.append(f"{labels_l[ri]} {rm.group(1).strip()}\t{rm.group(2)} {rm.group(3).strip()}")
        else:
            formatted_rows.append(f"{labels_l[ri]} {rw}")

    if is_match and all("\t" in fr for fr in formatted_rows):
        if "list-i" not in stem.lower():
            new_stem = f"{stem.strip()}\nList-I\tList-II\n" + "\n".join(formatted_rows) + "\nCodes:"
        else:
            new_stem = f"{stem.strip()}\n" + "\n".join(formatted_rows) + "\nCodes:"
        return new_stem, opts, "MATCH_LIST"
    else:
        new_stem = f"{stem.strip()}\n" + "\n".join(formatted_rows) + "\nCodes:"
        return new_stem, opts, ("MATCH_LIST" if is_match else "MULTI_STATEMENT")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--apply", action="store_true")
    args = ap.parse_args()

    conn = sqlite3.connect(DB_PATH)
    cur = conn.cursor()
    rows = cur.execute("""
        SELECT q.id, q.paper_id, p.title, q.q_number, q.question_pattern,
               q.question_stem, q.option_1, q.option_2, q.option_3, q.option_4, q.correct_option
        FROM questions q JOIN papers p ON q.paper_id = p.id
    """).fetchall()

    updates = []
    deletes = []
    unresolved = []

    for r in rows:
        qid, pid, ptitle, qn, pat, stem, o1, o2, o3, o4, cop = r
        stem_s = (stem or "").strip()
        o1_s, o2_s, o3_s, o4_s = (o1 or "").strip(), (o2 or "").strip(), (o3 or "").strip(), (o4 or "").strip()

        # 1. Strip leaked "Answer: X 189. Next Q..." or "(5) Question not attempted" from option_4
        if re.search(r"\s+Answer\s*:\s*[A-D1-4]\b", o4_s, re.I) or re.search(r"\(5\)\s*Question\s+not\s+attempted", o4_s, re.I):
            cleaned_o4 = re.split(r"\s+Answer\s*:\s*[A-D1-4]\b", o4_s, flags=re.I)[0].strip()
            cleaned_o4 = re.sub(r"\s*\(5\)\s*Question\s+not\s+attempted.*$", "", cleaned_o4, flags=re.I).strip()
            if cleaned_o4 and cleaned_o4 != o4_s:
                o4_s = cleaned_o4
                updates.append((stem_s, pat, build_p2_structured(stem_s, pat, ptitle), o1_s, o2_s, o3_s, o4_s, qid))
                continue

        # 2. Repair swallowed Match-List or Codes in O1..O4
        is_valid_code_opt = bool(re.match(r"^\(?[A-Da-d1-4]\)?[\s\-–]*(?:\(?[IVX1-4]+\)?|[a-d])[,;\s]+", o1_s))
        needs_match_repair = (
            re.search(r"match\s+(?:the\s+)?following|list[\s\-]*[iI12]\b", stem_s, re.I)
            and not is_valid_code_opt
            and (
                re.search(r"\b[bc]\.\s+[A-Z]", o1_s)
                or re.search(r"\b[cd]\.\s+[A-Z]", o2_s)
                or re.search(r"Codes\s*[:：]|\b[BC]\.\s*[a-d]-\d", o4_s, re.I)
            )
        ) or re.search(r"\s+Codes\s*[:：]", o4_s, re.I)

        if needs_match_repair:
            repaired = repair_swallowed_match_row(stem_s, o1_s, o2_s, o3_s, o4_s)
            if repaired:
                new_stem, new_opts, new_pat = repaired
                updates.append((new_stem, new_pat, build_p2_structured(new_stem, new_pat, ptitle), new_opts[0], new_opts[1], new_opts[2], new_opts[3], qid))
            else:
                unresolved.append(("MATCH_REPAIR_FAILED", qid, ptitle, stem_s[:70], o4_s[:90]))
            continue

        # 3. Check remaining tiny/broken stubs (< 8 char stem or empty/dup options)
        opts_cur = [o1_s, o2_s, o3_s, o4_s]
        if len(stem_s) < 8 or any(not x for x in opts_cur) or len(set(x.lower() for x in opts_cur)) < 3:
            unresolved.append(("STUB_OR_DUP", qid, ptitle, stem_s[:70], str(opts_cur)[:90]))

    print(f"Updates prepared: {len(updates)} | Unresolved: {len(unresolved)}")
    for u in updates[:8]:
        print("\nSAMPLE FIXED:", u[7], "| pat:", u[1])
        print("  STEM:", repr(u[0][:150]))
        print("  OPTS:", [u[3], u[4], u[5], u[6]])
    print("\nUnresolved items:")
    for x in unresolved[:20]:
        print(" ", x)

    if args.apply and updates:
        cur.executemany(
            """UPDATE questions
               SET question_stem=?, question_pattern=?, structured_json=?,
                   option_1=?, option_2=?, option_3=?, option_4=?
               WHERE id=?""",
            updates,
        )
        conn.commit()
        print(f"Applied {len(updates)} repairs to SQLite!")

    conn.close()


if __name__ == "__main__":
    main()
