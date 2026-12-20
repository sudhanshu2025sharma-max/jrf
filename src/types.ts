export type PaperType = 'PAPER_1' | 'PAPER_2';

export type QuestionPattern =
  | 'MCQ'
  | 'STATEMENT_I_II'
  | 'ASSERTION_REASON'
  | 'MATCH_LIST'
  | 'MULTI_STATEMENT'
  | 'SEQUENCE'
  | 'DATA_INTERPRETATION'
  | 'COMPREHENSION';

export interface TopicUnit {
  id: string;
  paper_type: PaperType;
  unit_number: number;
  name: string;
  short_name: string;
  subtopics_json: string;
  weightage_marks: number;
  question_count?: number;
}

export interface PaperSet {
  id: string;
  paper_type: PaperType;
  subject: string;
  title: string;
  cycle: string | null;
  exam_date: string | null;
  shift: string | null;
  total_questions: number;
  has_answer_key: number;
  keyed_count?: number;
}

export interface QuestionRecord {
  id: string;
  paper_id: string;
  paper_type: PaperType;
  q_number: number;
  question_pattern: QuestionPattern;
  topic_id: string | null;
  topic_name?: string | null;
  topic_short_name?: string | null;
  unit_number?: number | null;
  paper_title?: string | null;
  cycle?: string | null;
  subtopic: string | null;
  passage_id: string | null;
  passage_type?: string | null;
  passage_text?: string | null;
  passage_table_json?: string | null;
  passage_image_url?: string | null;
  question_stem: string;
  structured_json: string | null;
  option_1: string;
  option_2: string;
  option_3: string;
  option_4: string;
  correct_option: number | null;
  answer_source: string | null;
  explanation: string | null;
  reference_url: string | null;
  image_url: string | null;
  source_page?: number | null;
}

export interface OfflinePack {
  pack_version: number;
  exported_at: string;
  papers: PaperSet[];
  passages: Array<{
    id: string;
    paper_id: string;
    passage_type: string;
    title: string | null;
    content_text: string;
    table_json: string | null;
    image_url: string | null;
  }>;
  questions: QuestionRecord[];
  topics: TopicUnit[];
}

export interface TopicAnalytics extends TopicUnit {
  total_bank: number;
  attempted: number;
  correct: number;
  avg_time_sec: number;
  accuracy_pct: number | null;
  estimated_marks: number;
  potential_gain_marks: number;
  status: 'STRONG' | 'MODERATE' | 'WEAK' | 'UNASSESSED';
}

export interface AnalyticsResponse {
  projected: {
    paper_1_of_100: number;
    paper_2_of_200: number;
    total_of_300: number;
    target_marks: number;
    gap_to_200: number;
  };
  topics: TopicAnalytics[];
  patterns: Array<{
    question_pattern: string;
    total_bank: number;
    attempted: number;
    correct: number;
  }>;
  roi_priority_units: TopicAnalytics[];
  recent_attempts: Array<{
    id: string;
    title: string;
    mode: string;
    submitted_at: string;
    score_marks: number;
    max_marks: number;
    projected_300_score: number | null;
    correct_count: number;
    total_questions: number;
  }>;
}

export interface HealthStats {
  ok: boolean;
  mode: 'turso' | 'local';
  papers_count: number;
  p1_papers: number;
  p2_papers: number;
  questions_count: number;
  p1_questions: number;
  p2_questions: number;
  keyed_questions: number;
  attempts_count: number;
}
