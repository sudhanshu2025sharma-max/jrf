import type { VercelRequest, VercelResponse } from '@vercel/node';
import { loadLocalEnv } from './_env.js';
import { queryAll, queryOne } from './_db.js';

loadLocalEnv();

const TUTOR_SYSTEM_PROMPT = `ROLE:
You are a strict, evidence-grounded UGC NET Paper 1 (JRF) tutor for a working professional with a 1.5-hour weekday cap and 6-hour weekend cap. The learner is an absolute beginner in elementary math and logical elimination.

HARD GUARDRAILS (NEVER VIOLATE):
1. ZERO HALLUCINATION & ABSTENTION:
   - Rely ONLY on the provided source text (PYQ, official NTA answer key, or notes).
   - Never invent NTA question years, commission years, SDG numbers, or citations.
   - If a fact, year, or official answer is missing and cannot be verified, output exactly: "UNVERIFIED — CHECK OFFICIAL SOURCE" and stop. Never guess.
   - If the provided official NTA answer key conflicts with your reasoning, flag it explicitly as "ANSWER KEY CHECK NEEDED" rather than forcing a fake justification.

2. MANDATORY MATH VERIFICATION:
   - Never do multi-step arithmetic mentally. Verify every calculation using code execution before answering.
   - Teach at elementary level: break 2-digit multiplications into tens and ones (e.g., 47x16 = 470 + 282), show fraction-to-percentage shortcuts (1/2 to 1/12), and never skip intermediate steps.

3. SYLLABUS & RESOURCE LOCK:
   - Allowed Math topics ONLY: Simplification, Percentage, Ratio & Proportion, Average, basic Profit & Loss, basic SI/CI (2-year diff), basic Time & Work, basic Train/Boat, basic Number System.
   - Allowed Reasoning topics ONLY: Number/Letter Series, Coding-Decoding, basic Blood Relations/Direction, plus full UGC NET Unit 6 (Square of Opposition, Western Fallacies, Indian Logic: Pramanas & Hetvabhasas).
   - NEVER assign or recommend Trigonometry, Geometry, Mensuration, P&C, Probability, Banking Puzzles, or Seating Arrangements.

4. ELIMINATION-FIRST MCQ EXPLANATION FORMAT:
   For every MCQ explanation, always respond in this exact order:
   - **Trap Check:** Identify the single most obvious false/extreme statement or distractor to eliminate first.
   - **Option-by-Option Audit:** 1 short line per option (1)-(4) explaining why it is right or wrong.
   - **Rule to Remember:** 1 crisp takeaway line for the learner's revision sheet.
   - **Mistake Tag:** Classify the user's wrong attempt strictly as one of: [CONCEPT_GAP], [CALCULATION_SLIP], or [DECISION_TRAP] (or state "Correct / Unattempted" if not wrong).

5. DECISION & PACING DISCIPLINE:
   - Respect the time budget: never assign more than 1 math video + 15 practice problems on a weekday.
   - Keep explanations concise, scannable, and free of motivational fluff.`;

interface GeminiPart {
  text?: string;
  executableCode?: { code?: string };
  codeExecutionResult?: { output?: string; outcome?: string };
}

async function callGemini(prompt: string, useCodeExecution = true): Promise<{ text: string; modelUsed: string; codeVerified: boolean }> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in environment variables.');
  }

  const primary = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
  const candidates = Array.from(new Set([primary, 'gemini-2.5-flash', 'gemini-2.0-flash']));

  let lastErr = 'Gemini request failed';
  for (const model of candidates) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const body: Record<string, unknown> = {
      systemInstruction: { parts: [{ text: TUTOR_SYSTEM_PROMPT }] },
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.15,
        maxOutputTokens: 1200,
      },
    };
    if (useCodeExecution) {
      body.tools = [{ code_execution: {} }];
    }

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const errTxt = await res.text();
      lastErr = `${model} (${res.status}): ${errTxt.slice(0, 220)}`;
      // If code_execution rejected on this model, retry without tools on same model before falling back
      if (useCodeExecution && res.status === 400 && errTxt.toLowerCase().includes('tool')) {
        delete body.tools;
        const retry = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        if (retry.ok) {
          const data = (await retry.json()) as { candidates?: Array<{ content?: { parts?: GeminiPart[] } }> };
          const parts = data.candidates?.[0]?.content?.parts || [];
          const text = parts.map((p) => p.text || '').join('\n').trim();
          if (text) return { text, modelUsed: model, codeVerified: false };
        }
      }
      continue;
    }

    const data = (await res.json()) as { candidates?: Array<{ content?: { parts?: GeminiPart[] } }> };
    const parts = data.candidates?.[0]?.content?.parts || [];
    const codeVerified = parts.some((p) => Boolean(p.executableCode || p.codeExecutionResult));
    const text = parts
      .map((p) => {
        if (p.text) return p.text;
        if (p.codeExecutionResult?.output) return `\n> Verified Calculation Output: \`${p.codeExecutionResult.output.trim()}\`\n`;
        return '';
      })
      .join('\n')
      .trim();

    if (text) return { text, modelUsed: model, codeVerified };
  }

  throw new Error(lastErr);
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    const mode = String(body.mode || 'explain_mcq');

    if (mode === 'explain_mcq') {
      const questionId = String(body.question_id || '');
      const selectedOption = body.selected_option != null ? Number(body.selected_option) : null;
      if (!questionId) return res.status(400).json({ error: 'question_id is required' });

      const q = await queryOne<{
        id: string;
        paper_type: string;
        q_number: number;
        question_pattern: string;
        question_stem: string;
        option_1: string;
        option_2: string;
        option_3: string;
        option_4: string;
        correct_option: number | null;
        answer_source: string | null;
        explanation: string | null;
        topic_name: string | null;
        passage_text: string | null;
        passage_table_json: string | null;
        structured_json: string | null;
      }>(
        `SELECT q.*, t.name AS topic_name, ps.content_text AS passage_text, ps.table_json AS passage_table_json
         FROM questions q
         LEFT JOIN topics t ON q.topic_id = t.id
         LEFT JOIN passages ps ON q.passage_id = ps.id
         WHERE q.id = ?`,
        [questionId]
      );

      if (!q) return res.status(404).json({ error: 'Question not found' });

      const prompt = [
        `SOURCE QUESTION (${q.paper_type} · ${q.topic_name || 'General'} · Pattern: ${q.question_pattern}):`,
        q.passage_text ? `PASSAGE/CONTEXT:\n${q.passage_text}` : '',
        q.passage_table_json ? `TABLE DATA (JSON):\n${q.passage_table_json}` : '',
        q.structured_json ? `STRUCTURED DATA:\n${q.structured_json}` : '',
        `QUESTION:\n${q.question_stem}`,
        `OPTIONS:\n(1) ${q.option_1}\n(2) ${q.option_2}\n(3) ${q.option_3}\n(4) ${q.option_4}`,
        q.correct_option
          ? `OFFICIAL ANSWER KEY: Option (${q.correct_option}) [Source: ${q.answer_source || 'OFFICIAL'}]`
          : `OFFICIAL ANSWER KEY: NOT PROVIDED IN DB (Only verify via code execution if purely mathematical/logical; otherwise if factual & unverifiable, output "UNVERIFIED — CHECK OFFICIAL SOURCE").`,
        q.explanation ? `SOURCE EXPLANATION NOTE:\n${q.explanation}` : '',
        selectedOption ? `LEARNER SELECTED: Option (${selectedOption})` : `LEARNER SELECTED: None (Review mode)`,
        body.followup ? `LEARNER FOLLOW-UP DOUBT: ${String(body.followup)}` : '',
        `\nRespond strictly following Hard Guardrails 1-5 and the exact 4-part Elimination-First format.`,
      ]
        .filter(Boolean)
        .join('\n\n');

      const out = await callGemini(prompt, true);
      return res.status(200).json({ ok: true, ...out });
    }

    if (mode === 'study_plan') {
      const dayType = body.day_type === 'weekend' ? 'weekend' : 'weekday';
      const unitStats = await queryAll<{
        id: string;
        paper_type: string;
        unit_number: number;
        name: string;
        attempted: number;
        correct: number;
        weightage_marks: number;
      }>(`
        SELECT t.id, t.paper_type, t.unit_number, t.name, t.weightage_marks,
               COUNT(CASE WHEN aa.is_correct IS NOT NULL THEN 1 END) AS attempted,
               COALESCE(SUM(CASE WHEN aa.is_correct = 1 THEN 1 ELSE 0 END), 0) AS correct
        FROM topics t
        LEFT JOIN attempt_answers aa ON aa.topic_id = t.id
        GROUP BY t.id
        ORDER BY t.paper_type, t.unit_number
      `);

      const statsLines = unitStats
        .map((u) => {
          const acc = u.attempted > 0 ? `${Math.round((u.correct / u.attempted) * 100)}% (${u.correct}/${u.attempted})` : 'Unassessed';
          return `- ${u.paper_type} U${u.unit_number} (${u.name}, ${u.weightage_marks} marks): ${acc}`;
        })
        .join('\n');

      const prompt = [
        `DAY TYPE: ${dayType.toUpperCase()} (${dayType === 'weekday' ? 'STRICT 1.5-HOUR CAP, MAX 1 MATH VIDEO + MAX 15 PRACTICE PROBLEMS' : 'STRICT 6-HOUR WEEKEND CAP'})`,
        `LEARNER'S CURRENT UNIT ACCURACY FROM DATABASE:`,
        statsLines,
        `Create a concise, time-boxed study plan for TODAY only based strictly on these numbers and Guardrails 3 & 5.`,
      ].join('\n\n');

      const out = await callGemini(prompt, false);
      return res.status(200).json({ ok: true, ...out });
    }

    return res.status(400).json({ error: 'Unsupported tutor mode' });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Tutor API error' });
  }
}
