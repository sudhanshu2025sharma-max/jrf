import re
import sqlite3

DB_PATH = "db/ugc_net.db"

# Exact page ranges verified from the Table of Contents of all 8 INSIGNIA Volumes (40 pages per part_k).
VOLUME_TOCS = {
    "LIS Volume 1": ("Volume 1", [
        ("UGC NET June 2023", 3, 29),
        ("UGC NET December 2022", 30, 59),
        ("UGC NET December 2021 & June 2022", 60, 91),
        ("NITTTR (National Institutes of Technical Teachers Training & Research)", 92, 108),
        ("West Bengal SET (WBSET) 2023", 109, 130),
        ("West Bengal SET (WBSET) 2022", 131, 158),
        ("West Bengal SET (WBSET) 2020", 159, 187),
        ("Maharashtra SET (MH-SET) 2023", 188, 209),
        ("Maharashtra SET (MH-SET) 2021", 210, 236),
        ("Maharashtra SET (MH-SET) 2020", 237, 261),
        ("Librarian Grade IV — Kerala Municipal Common Service 2023", 262, 279),
        ("Kerala PSC 2022", 280, 301),
        ("Kerala PSC 2017", 302, 314),
        ("Rajasthan SET 2023", 315, 338),
        ("MPPSC 2018", 339, 370),
        ("KVS Morning Shift 2023", 371, 398),
        ("KVS Evening Shift 2023", 399, 421),
        ("NVS Direct Recruitment 2022", 422, 436),
        ("NVS Special Recruitment 2022", 437, 453),
        ("AMU M.Lib.I.Sc. 2023", 454, 480),
    ]),
    "LIS question Papers (Volume 2) compiled by INSIGNIA": ("Volume 2", [
        ("Gurugram University Assistant Librarian 2023", 3, 26),
        ("LIS CUET PG Exam 2023", 27, 55),
        ("Telangana SET 2023", 56, 79),
        ("Telangana TREI-RB Junior College 2023", 80, 107),
        ("Telangana TREI-RB Degree College 2023", 108, 136),
        ("Telangana TREI-RB School Librarian 2023", 137, 165),
        ("DMER Assistant Librarian 2023", 166, 173),
        ("DMER Documentalist and Cataloguer 2023", 174, 181),
        ("DMER Library Assistant 2023", 182, 189),
        ("DMER Librarian 2023", 190, 199),
        ("DSSSB Library Exam 2023 (1st Shift)", 200, 218),
        ("DSSSB Library Exam 2023 (2nd Shift)", 219, 241),
        ("DSSSB Library Exam 2023 (3rd Shift)", 242, 261),
        ("Sree Chitra Tirunal Institute (SCTIMST) Librarian cum Documentation 2023", 262, 282),
        ("Kerala Legislature Secretariat Catalogue Assistant 2023", 283, 320),
    ]),
    "INSIGNIA V3": ("Volume 3", [
        ("Madhya Pradesh SET (MPSET) 2023", 4, 23),
        ("Physical Research Laboratory (PRL) Ahmedabad 2023", 24, 41),
        ("NIT Rourkela Library & Information Assistant 2023", 42, 51),
        ("IIT Ropar Assistant Librarian 2023", 52, 58),
        ("JKPSC Librarian (Health & Medical Education) 2023", 59, 77),
        ("JKPSC Chief Librarian 2023", 78, 96),
        ("Jammu & Kashmir SET (JKSET) 2023", 97, 120),
        ("IHMCT Librarian 2023", 121, 131),
        ("UPPSC Set-I Librarian 2023", 132, 151),
        ("UPPSC Set-II Librarian 2023", 152, 168),
        ("Dr. Rammanohar Lohia Avadh University Assistant Librarian 2022", 169, 176),
        ("Karnataka SET (KSET) 2020", 177, 203),
        ("Karnataka SET (KSET) 2018", 204, 230),
        ("Karnataka SET (KSET) Paper II 2017", 231, 242),
        ("Karnataka SET (KSET) Paper III 2017", 243, 260),
        ("Karnataka SET (KSET) Paper II 2016", 261, 274),
        ("Karnataka SET (KSET) Paper III 2016", 275, 294),
        ("Maharashtra SET (MH-SET) 2019", 295, 318),
        ("Maharashtra SET (MH-SET) Paper II 2018", 319, 327),
        ("Maharashtra SET (MH-SET) Paper III 2018", 328, 345),
        ("Tamil Nadu General Subordinate Service Librarian 2019", 346, 379),
        ("TNPSC Librarian (Degree Std) Exam 2019", 380, 415),
        ("Kerala PSC Catalogue Assistant (Legislature Secretariat) 2017", 416, 430),
        ("Kerala Common Pool Library Librarian Grade-IV 2017", 431, 447),
        ("Kerala State Central Library Librarian Grade-IV 2016", 448, 461),
        ("Kerala State Central Library Librarian Grade-III 2015", 462, 475),
        ("Kerala Municipal Common Service Librarian Grade-III 2014", 476, 486),
        ("Rani Lakshmi Bai Central Agricultural University Library Assistant 2019-20", 487, 494),
        ("West Bengal SET (WBSET) 2018", 495, 518),
        ("Tripura PSC Librarian 2010", 519, 560),
    ]),
    "INSIGNIA V4": ("Volume 4", [
        ("West Bengal SET (WBSET) 2024", 3, 28),
        ("Kerala PSC 2024", 29, 51),
        ("Karnataka SET (KSET) 2023", 52, 72),
        ("Uttarakhand SET (U-SET) 2023", 73, 95),
        ("EMRS Librarian Examination 2023", 96, 108),
        ("EMRS Librarian Re-Examination 2023", 109, 122),
        ("NTA UGC NET December 2023", 123, 152),
        ("AMU Ph.D. Entrance Exam 2022-23", 153, 160),
        ("AMU Ph.D. Entrance Exam 2021-22", 161, 171),
        ("IIT Hyderabad Library Information Assistant 2023", 172, 179),
        ("IIT Hyderabad Junior Library Information Assistant 2023", 180, 187),
        ("NCERT Professional Assistant (PA)", 188, 205),
        ("NCERT Semi-Professional Assistant (SPA)", 206, 219),
        ("Gujarat SET (GSET) 2021", 220, 242),
        ("Gujarat SET (GSET) 2019", 243, 263),
        ("Gujarat SET (GSET) 2018", 264, 288),
        ("Gujarat SET (GSET) 2017 Paper-II", 289, 298),
        ("Gujarat SET (GSET) 2017 Paper-III", 299, 314),
        ("Gujarat SET (GSET) 2016 Paper-II", 315, 323),
        ("Gujarat SET (GSET) 2016 Paper-III", 324, 339),
        ("Gujarat SET (GSET) 2014 Paper-II", 340, 348),
        ("Gujarat SET (GSET) 2014 Paper-III", 349, 363),
        ("RSMSSB Librarian Grade III 2022", 364, 379),
        ("RSMSSB Librarian Grade III 2020", 380, 397),
        ("RPSC Librarian Grade-II 2020", 398, 440),
    ]),
    "INSIGNIA V5": ("Volume 5", [
        ("AMU Ph.D. Entrance Exam 2023-24", 3, 10),
        ("Gujarat SET (GSET) 2023", 11, 36),
        ("Gujarat Technological University Librarian 2024", 37, 45),
        ("Andhra Pradesh SET (APSET) 2024", 46, 71),
        ("GGSIU Librarian 2024", 72, 89),
        ("NE-SLET (Assam / N.E. Region) 2024", 90, 117),
        ("HNGU Ph.D. Entrance Exam 2024", 118, 126),
        ("Shivaji University Kolhapur Ph.D. Entrance Exam 2024", 127, 135),
        ("SPA Bhopal Assistant Librarian 2023", 136, 147),
        ("SPA Bhopal Library Assistant 2024", 148, 161),
        ("ISRO Library Assistant 2024", 162, 176),
        ("SDSC SHAR (ISRO) Library Assistant 2024", 177, 190),
        ("RPSC 1st Paper Librarian / Asst. Prof. 2024", 191, 222),
        ("RPSC 2nd Paper Librarian / Asst. Prof. 2024", 223, 256),
        ("UNIRAJ PAT (University of Rajasthan) Ph.D. Exam 2021 & 2022", 257, 269),
        ("Gurugram University Assistant Librarian 2024", 270, 279),
        ("AMU M.Lib.I.Sc. Entrance Test 2024-25", 280, 320),
    ]),
    "LIS papers (Volume 6) by INSIGNIA": ("Volume 6", [
        ("UGC NET-JRF June 2024", 5, 30),
        ("Chhattisgarh SET (CGSET) 2024", 31, 54),
        ("JKPSC 2024", 55, 81),
        ("JPA (University of Kashmir) 2024", 82, 93),
        ("Assam PSC 2024", 94, 105),
        ("Maharashtra SET (MH-SET) 2024", 106, 129),
        ("Rajasthan PSC Paper I (College Edu. Deptt.) 2024", 130, 162),
        ("Rajasthan PSC Paper II (College Edu. Deptt.) 2024", 163, 193),
        ("Rajasthan High Court 2024", 194, 219),
        ("Karnataka SET (KSET) 2024", 220, 243),
        ("Haryana SSC (HSSC) Librarian 2024", 244, 259),
        ("SLIA — IIT Ropar 2024", 260, 268),
        ("LIA — IIT Ropar 2024", 269, 278),
        ("Kerala PSC Librarian Grade 2024", 279, 296),
        ("PSSSB (Punjab) Librarian 2024", 297, 320),
    ]),
    "Volume 7 compiled by INSIGNIA(2)": ("Volume 7", [
        ("UGC NET June 2025", 5, 29),
        ("UGC NET December 2025", 30, 55),
        ("West Bengal SET (WBSET) 2025", 56, 75),
        ("NIT Jamshedpur Assistant Librarian 2025", 76, 92),
        ("IIT (ISM) Dhanbad Senior Technician (Library) 2025", 93, 101),
        ("DSSSB Librarian 2025", 102, 118),
        ("Maharashtra SET (MH-SET) 2025", 119, 141),
        ("Rajasthan Grade III Librarian 2025", 142, 160),
        ("AMU Ph.D. Entrance Paper 2025", 161, 168),
        ("AMU M.Lib.I.Sc. Entrance Paper 2025", 169, 200),
    ]),
    "Volume 8 Compiled by INSIGNIA": ("Volume 8", [
        ("KPSC Professional Assistant Grade II (Library) 2026", 4, 21),
        ("Mizoram PSC Librarian Technical Paper-I 2026", 22, 28),
        ("Mizoram PSC Librarian Technical Paper-II 2026", 29, 33),
        ("Mizoram PSC Librarian Technical Paper-III 2026", 34, 38),
        ("NCERT Professional Assistant 2026", 39, 54),
        ("KPSC Catalogue Assistant (Kerala Legislature Secretariat) 2026", 55, 67),
        ("VSSC Library Assistant 2026", 68, 79),
        ("Govt. Museum & Art Gallery Librarian 2026", 80, 88),
        ("KPSC Librarian Grade IV & Cultural Assistant 2026", 89, 101),
        ("DRDO CEPTAM Tier II STA-B Library Science 2026", 102, 116),
        ("CSIR-CECRI Technical Assistant (Library Science) Paper-III 2025", 117, 130),
        ("High Court of MP Jabalpur 2025", 131, 140),
        ("RRB Librarian 2025", 141, 147),
        ("Telangana SET (TG-SET) 2025", 148, 164),
        ("IIT (ISM) Dhanbad Senior Technician (Library) 2025 (Vol 8)", 165, 170),
        ("Madhya Pradesh PSC (MPPSC) 2024", 171, 193),
        ("Gujarat SET (GSET) 2022", 194, 240),
    ]),
}


def slugify(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", s.lower()).strip("_")


def find_exam_for_page(entries, gpage: int):
    for title, start_p, end_p in entries:
        if start_p <= gpage <= end_p:
            return title
    # Fallback to nearest entry
    if gpage < entries[0][1]:
        return entries[0][0]
    return entries[-1][0]


def main():
    conn = sqlite3.connect(DB_PATH)
    conn.execute("PRAGMA foreign_keys = OFF;")

    rows = conn.execute(
        """SELECT q.id, q.paper_id, q.source_page, p.cycle, p.source_file
           FROM questions q
           JOIN papers p ON q.paper_id = p.id
           WHERE p.paper_type = 'PAPER_2'
           ORDER BY p.cycle, q.paper_id, q.q_number"""
    ).fetchall()

    print(f"Loaded {len(rows)} Paper 2 questions to map to exact exam papers.")
    old_p2_ids = [r[0] for r in conn.execute("SELECT id FROM papers WHERE paper_type = 'PAPER_2'").fetchall()]

    new_papers = {}
    q_updates = []  # (new_paper_id, exam_title, qid)

    for qid, old_pid, src_page, old_cycle, src_file in rows:
        m_part = re.search(r"part[_\s]?(\d+)", old_pid, re.I)
        part_num = int(m_part.group(1)) if m_part else 1
        gpage = (part_num - 1) * 40 + (src_page or 1)

        vol_info = VOLUME_TOCS.get(old_cycle)
        if not vol_info:
            continue
        vol_label, entries = vol_info
        exam_title = find_exam_for_page(entries, gpage)
        new_pid = f"p2_{slugify(vol_label)}_{slugify(exam_title)}"

        if new_pid not in new_papers:
            m_year = re.search(r"\b(20\d{2})\b", exam_title)
            yr = m_year.group(1) if m_year else None
            new_papers[new_pid] = {
                "id": new_pid,
                "paper_type": "PAPER_2",
                "subject": "Library and Information Science",
                "title": exam_title,
                "cycle": vol_label,
                "exam_date": f"{yr}-01-01" if yr else None,
                "shift": None,
                "source_file": src_file,
            }
        q_updates.append((new_pid, exam_title, qid))

    # Delete old chunked Paper 2 papers (NOT questions! FK is OFF while reassigning)
    for opid in old_p2_ids:
        if opid not in new_papers:
            conn.execute("DELETE FROM papers WHERE id = ?", (opid,))

    for np in new_papers.values():
        conn.execute(
            """INSERT OR REPLACE INTO papers
               (id, paper_type, subject, title, cycle, exam_date, shift, source_file, total_questions, has_answer_key)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 1)""",
            (np["id"], np["paper_type"], np["subject"], np["title"], np["cycle"], np["exam_date"], np["shift"], np["source_file"]),
        )

    for new_pid, exam_title, qid in q_updates:
        conn.execute("UPDATE questions SET paper_id = ?, subtopic = ? WHERE id = ?", (new_pid, exam_title, qid))

    # Renumber q_number sequentially per exam paper and recompute total_questions & has_answer_key
    for new_pid in new_papers:
        qids = [r[0] for r in conn.execute("SELECT id FROM questions WHERE paper_id = ? ORDER BY source_page, rowid", (new_pid,)).fetchall()]
        for idx, qid in enumerate(qids, 1):
            conn.execute("UPDATE questions SET q_number = ? WHERE id = ?", (idx, qid))
        keyed = conn.execute("SELECT COUNT(*) FROM questions WHERE paper_id = ? AND correct_option IS NOT NULL", (new_pid,)).fetchone()[0]
        conn.execute("UPDATE papers SET total_questions = ?, has_answer_key = ? WHERE id = ?", (len(qids), 1 if keyed > 0 else 0, new_pid))

    conn.commit()
    conn.execute("PRAGMA foreign_keys = ON;")

    p2_summary = conn.execute("SELECT COUNT(*), SUM(total_questions) FROM papers WHERE paper_type = 'PAPER_2'").fetchone()
    sample_exams = conn.execute("SELECT cycle, title, total_questions FROM papers WHERE paper_type = 'PAPER_2' ORDER BY cycle, title LIMIT 25").fetchall()
    conn.close()
    print(f"Split Paper 2 into {p2_summary[0]} individual exam papers ({p2_summary[1]} questions)!")
    for s in sample_exams:
        print(f"  [{s[0]}] {s[1]} -> {s[2]} Qs")


if __name__ == "__main__":
    main()
