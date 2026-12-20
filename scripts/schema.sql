PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS topics (
  id TEXT PRIMARY KEY,
  paper_type TEXT NOT NULL CHECK (paper_type IN ('PAPER_1', 'PAPER_2')),
  unit_number INTEGER NOT NULL,
  name TEXT NOT NULL,
  short_name TEXT NOT NULL,
  subtopics_json TEXT NOT NULL,
  weightage_marks INTEGER NOT NULL DEFAULT 10
);

CREATE TABLE IF NOT EXISTS papers (
  id TEXT PRIMARY KEY,
  paper_type TEXT NOT NULL CHECK (paper_type IN ('PAPER_1', 'PAPER_2')),
  subject TEXT NOT NULL,
  title TEXT NOT NULL,
  cycle TEXT,
  exam_date TEXT,
  shift TEXT,
  source_file TEXT NOT NULL,
  total_questions INTEGER NOT NULL DEFAULT 0,
  has_answer_key INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS passages (
  id TEXT PRIMARY KEY,
  paper_id TEXT NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
  passage_type TEXT NOT NULL CHECK (passage_type IN ('DI_TABLE', 'RC_PASSAGE', 'CASE_STUDY')),
  title TEXT,
  content_text TEXT NOT NULL,
  table_json TEXT,
  image_url TEXT
);

CREATE TABLE IF NOT EXISTS questions (
  id TEXT PRIMARY KEY,
  paper_id TEXT NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
  paper_type TEXT NOT NULL CHECK (paper_type IN ('PAPER_1', 'PAPER_2')),
  q_number INTEGER NOT NULL,
  question_pattern TEXT NOT NULL,
  topic_id TEXT REFERENCES topics(id),
  subtopic TEXT,
  passage_id TEXT REFERENCES passages(id),
  question_stem TEXT NOT NULL,
  structured_json TEXT,
  option_1 TEXT NOT NULL,
  option_2 TEXT NOT NULL,
  option_3 TEXT NOT NULL,
  option_4 TEXT NOT NULL,
  correct_option INTEGER CHECK (correct_option IN (1, 2, 3, 4)),
  answer_source TEXT,
  explanation TEXT,
  reference_url TEXT,
  image_url TEXT,
  difficulty TEXT NOT NULL DEFAULT 'MEDIUM',
  source_page INTEGER
);

CREATE INDEX IF NOT EXISTS idx_questions_paper ON questions(paper_id, q_number);
CREATE INDEX IF NOT EXISTS idx_questions_type_topic ON questions(paper_type, topic_id);
CREATE INDEX IF NOT EXISTS idx_questions_pattern ON questions(question_pattern);

CREATE TABLE IF NOT EXISTS mock_attempts (
  id TEXT PRIMARY KEY,
  user_profile TEXT NOT NULL DEFAULT 'default',
  mode TEXT NOT NULL,
  title TEXT NOT NULL,
  paper_ids_json TEXT NOT NULL,
  started_at TEXT NOT NULL,
  submitted_at TEXT,
  duration_seconds INTEGER NOT NULL DEFAULT 0,
  total_questions INTEGER NOT NULL,
  attempted_count INTEGER NOT NULL DEFAULT 0,
  correct_count INTEGER NOT NULL DEFAULT 0,
  incorrect_count INTEGER NOT NULL DEFAULT 0,
  score_marks REAL NOT NULL DEFAULT 0,
  max_marks REAL NOT NULL,
  projected_300_score REAL
);

CREATE TABLE IF NOT EXISTS attempt_answers (
  id TEXT PRIMARY KEY,
  attempt_id TEXT NOT NULL REFERENCES mock_attempts(id) ON DELETE CASCADE,
  question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  selected_option INTEGER,
  is_correct INTEGER,
  marked_for_review INTEGER NOT NULL DEFAULT 0,
  time_spent_sec INTEGER NOT NULL DEFAULT 0,
  topic_id TEXT
);

CREATE INDEX IF NOT EXISTS idx_attempt_answers_attempt ON attempt_answers(attempt_id);
CREATE INDEX IF NOT EXISTS idx_attempt_answers_topic ON attempt_answers(topic_id, is_correct);

CREATE TABLE IF NOT EXISTS bookmarks (
  question_id TEXT PRIMARY KEY REFERENCES questions(id) ON DELETE CASCADE,
  tag TEXT NOT NULL DEFAULT 'REVISIT',
  note TEXT,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS study_todos (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  paper_tag TEXT NOT NULL DEFAULT 'GENERAL',
  duration_min INTEGER NOT NULL DEFAULT 15,
  remind_at TEXT,
  completed INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'AI_PLAN',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Seed Official NTA UGC NET Paper 1 Units (1-10)
INSERT OR REPLACE INTO topics (id, paper_type, unit_number, name, short_name, subtopics_json, weightage_marks) VALUES
('p1_u1', 'PAPER_1', 1, 'Teaching Aptitude', 'Teaching', '["Concept & Objectives of Teaching","Levels of Teaching (Memory, Understanding, Reflective)","Learner Characteristics","Factors Affecting Teaching","Methods of Teaching (SWAYAM, MOOCs)","Teaching Support System & ICT","Evaluation Systems (CBCS, OBE, Rubrics)"]', 10),
('p1_u2', 'PAPER_1', 2, 'Research Aptitude', 'Research', '["Research Meaning, Types & Characteristics","Positivism & Post-positivism","Methods of Research (Experimental, Descriptive, Historical, Qualitative, Quantitative)","Steps of Research & Sampling","Thesis & Article Writing (APA/MLA)","Application of ICT in Research","Research Ethics & Plagiarism"]', 10),
('p1_u3', 'PAPER_1', 3, 'Comprehension', 'Comprehension', '["Reading Passage Analysis","Inference & Main Idea","Author Tone & Contextual Meaning"]', 10),
('p1_u4', 'PAPER_1', 4, 'Communication', 'Communication', '["Communication Meaning, Types & Models","Effective Communication (Verbal/Non-verbal)","Intercultural & Group Communication","Classroom Communication","Barriers to Effective Communication","Mass-Media and Society"]', 10),
('p1_u5', 'PAPER_1', 5, 'Mathematical Reasoning and Aptitude', 'Math Reasoning', '["Types of Reasoning","Number Series, Letter Series & Codes","Relationships & Blood Relations","Mathematical Aptitude (Fraction, Time & Distance, Ratio, Percentage, Profit & Loss, Interest, Averages)"]', 10),
('p1_u6', 'PAPER_1', 6, 'Logical Reasoning', 'Logical Reasoning', '["Structure of Arguments & Categorical Propositions","Square of Opposition","Mood and Figure & Formal/Informal Fallacies","Deductive and Inductive Reasoning","Analogies & Venn Diagrams","Indian Logic (Pramanas, Hetvabhasas, Anumana)"]', 10),
('p1_u7', 'PAPER_1', 7, 'Data Interpretation', 'Data Interpretation', '["Sources, Acquisition and Classification of Data","Quantitative and Qualitative Data","Graphical Representation & Tables","Data Interpretation & Governance"]', 10),
('p1_u8', 'PAPER_1', 8, 'Information and Communication Technology (ICT)', 'ICT', '["ICT General Abbreviations & Terminology","Internet, Intranet, Email, Audio/Video Conferencing","Digital Initiatives in Higher Education","ICT and Governance & Cyber Security"]', 10),
('p1_u9', 'PAPER_1', 9, 'People, Development and Environment', 'Environment', '["Development and Environment (MDGs & SDGs)","Human and Environment Interaction","Environmental Issues (Air, Water, Soil, Noise, Waste)","Climate Change & Impacts of Pollutants","Natural and Energy Resources (Solar, Wind, Hydro, Biomass)","Natural Hazards & Mitigation","Environmental Protection Act, Kyoto, Paris Agreement, ISA"]', 10),
('p1_u10', 'PAPER_1', 10, 'Higher Education System', 'Higher Education', '["Institutions of Higher Learning in Ancient India","Evolution of Higher Learning Post-Independence","Oriental, Conventional & Non-conventional Learning","Professional, Technical and Skill Based Education","Value Education & Environmental Education","Policies, Governance & NEP 2020"]', 10);

-- Seed Official NTA UGC NET Paper 2 (Library & Information Science - Code 59) Units (1-10)
INSERT OR REPLACE INTO topics (id, paper_type, unit_number, name, short_name, subtopics_json, weightage_marks) VALUES
('p2_u1', 'PAPER_2', 1, 'Data, Information, Knowledge & Communication', 'Info & Comm', '["Data, Information, Knowledge & Wisdom (DIKW)","Information Life Cycle & Transfer","Communication Channels, Models & Barriers","Information Society & Knowledge Economy","Intellectual Property Rights (Copyright, Patents, Plagiarism, RTI)","Library Legislation & Press Acts"]', 20),
('p2_u2', 'PAPER_2', 2, 'Historical Development, Laws & Library Profession', 'Laws & History', '["Historical Development of Libraries in India","Five Laws of Library Science (Ranganathan)","Library Associations (ILA, IASLIC, IATLIS, ALA, IFLA, CILIP)","Library Legislation in Indian States","Public Library Acts & Delivery of Books Act","LIS Education & Professional Ethics"]', 20),
('p2_u3', 'PAPER_2', 3, 'Information Sources & Reference Services', 'Info Sources', '["Primary, Secondary & Tertiary Sources","Print vs Electronic Information Sources","Dictionaries, Encyclopedias, Yearbooks, Directories, Bibliographies","Abstracting & Indexing Periodicals","Reference Service (Ready & Long-Range)","Evaluation of Reference Sources"]', 20),
('p2_u4', 'PAPER_2', 4, 'Information Services, User Studies & Consortia', 'User Services', '["CAS, SDI, Document Delivery & Translation Services","Alerting Services & Referral Services","User Studies & User Education / Information Literacy","Resource Sharing & Library Consortia (INFLIBNET, e-ShodhSindhu, DELNET)","Web 2.0/3.0 Services & Virtual Reference"]', 20),
('p2_u5', 'PAPER_2', 5, 'Universe of Knowledge & Library Classification', 'Classification', '["Universe of Knowledge & Modes of Formation of Subjects","Canons & Principles of Classification","Dewey Decimal Classification (DDC)","Universal Decimal Classification (UDC)","Colon Classification (CC) & Facet Analysis","Trends in Classification & Ontologies / SKOS"]', 20),
('p2_u6', 'PAPER_2', 6, 'Cataloguing, Metadata & Subject Indexing', 'Cataloguing', '["Canons & Principles of Cataloguing","AACR-2, CCC & RDA","Bibliographic Formats (MARC 21, ISO 2709, UNIMARC, CCF)","Metadata Standards (Dublin Core, METS, MODS, BIBFRAME)","FRBR, FRAD & FRSAD","Pre-coordinate & Post-coordinate Indexing (Chain, PRECIS, POPSI, KWIC, Thesaurus)"]', 20),
('p2_u7', 'PAPER_2', 7, 'Management of Libraries & Information Centres', 'Management', '["Schools of Management Thought & Principles","Collection Development, Acquisition & Serials Control","Circulation, Stock Verification & Preservation","Human Resource Management & Performance Appraisal","Financial Management (PPBS, Zero-Based Budgeting)","PERT, CPM, TQM, Six Sigma & Change Management"]', 20),
('p2_u8', 'PAPER_2', 8, 'Information Technology & Library Automation', 'IT & Automation', '["Computer Architecture, OS & File Formats","Networking, Protocols, Topologies & Internet","Library Automation & ILMS (Koha, Soul, Libsys, Evergreen)","Barcode, RFID, QR Code & Smart Card Technology","Digital Libraries & Institutional Repositories (DSpace, Greenstone, EPrints)","OAI-PMH, Z39.50, SRU/SRW, Cloud Computing & AI in Libraries"]', 20),
('p2_u9', 'PAPER_2', 9, 'Research Methodology & Bibliometrics', 'Research & Metrics', '["Research Types, Design, Hypothesis & Sampling","Data Collection Tools & Statistical Methods","Bibliometrics, Scientometrics, Informetrics & Webometrics","Laws of Bibliometrics (Lotka, Bradford, Zipf)","Citation Analysis, Impact Factor, h-index, g-index, Altmetrics","Research Reporting & Citation Styles"]', 20),
('p2_u10', 'PAPER_2', 10, 'Academic, Public, Special Libraries & Agencies', 'Library Systems', '["Academic Library Systems (School, College, University)","Public Library Systems & National Library of India","Special Libraries & Information Centres","National Information Systems (NISCAIR/NIScPR, DESIDOC, NASSDOC, SENDOC)","International Agencies (UNESCO, IFLA, FID, OCLC, WIPO)","Knowledge Management & Digital Preservation"]', 20);
