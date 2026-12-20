import type { VercelRequest, VercelResponse } from '@vercel/node';
import { queryAll } from './_db.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    const topicRows = await queryAll<{
      id: string;
      paper_type: string;
      unit_number: number;
      name: string;
      short_name: string;
      weightage_marks: number;
      total_bank: number;
      attempted: number;
      correct: number;
      avg_time_sec: number;
    }>(`
      SELECT
        t.id, t.paper_type, t.unit_number, t.name, t.short_name, t.weightage_marks,
        (SELECT COUNT(*) FROM questions q WHERE q.topic_id = t.id) AS total_bank,
        COUNT(CASE WHEN aa.is_correct IS NOT NULL THEN 1 END) AS attempted,
        COALESCE(SUM(CASE WHEN aa.is_correct = 1 THEN 1 ELSE 0 END), 0) AS correct,
        COALESCE(AVG(NULLIF(aa.time_spent_sec, 0)), 0) AS avg_time_sec
      FROM topics t
      LEFT JOIN attempt_answers aa ON aa.topic_id = t.id
      GROUP BY t.id
      ORDER BY t.paper_type, t.unit_number
    `);

    const patternRows = await queryAll<{
      question_pattern: string;
      total_bank: number;
      attempted: number;
      correct: number;
    }>(`
      SELECT
        q.question_pattern,
        COUNT(DISTINCT q.id) AS total_bank,
        COUNT(CASE WHEN aa.is_correct IS NOT NULL THEN 1 END) AS attempted,
        COALESCE(SUM(CASE WHEN aa.is_correct = 1 THEN 1 ELSE 0 END), 0) AS correct
      FROM questions q
      LEFT JOIN attempt_answers aa ON aa.question_id = q.id
      GROUP BY q.question_pattern
      ORDER BY total_bank DESC
    `);

    const recentAttempts = await queryAll<{
      id: string;
      title: string;
      mode: string;
      submitted_at: string;
      score_marks: number;
      max_marks: number;
      projected_300_score: number | null;
      correct_count: number;
      total_questions: number;
    }>(`
      SELECT id, title, mode, submitted_at, score_marks, max_marks, projected_300_score, correct_count, total_questions
      FROM mock_attempts
      ORDER BY COALESCE(submitted_at, started_at) DESC
      LIMIT 15
    `);

    const enrichedTopics = topicRows.map((t) => {
      const attempted = Number(t.attempted || 0);
      const correct = Number(t.correct || 0);
      const weight = Number(t.weightage_marks || 10);
      const accuracy = attempted > 0 ? correct / attempted : null;
      const estimatedMarks = accuracy !== null ? accuracy * weight : weight * 0.4;
      const potentialGain = Math.max(0, weight - estimatedMarks);
      let status: 'STRONG' | 'MODERATE' | 'WEAK' | 'UNASSESSED' = 'UNASSESSED';
      if (accuracy !== null) {
        if (accuracy >= 0.75) status = 'STRONG';
        else if (accuracy >= 0.55) status = 'MODERATE';
        else status = 'WEAK';
      }
      return {
        ...t,
        attempted,
        correct,
        accuracy_pct: accuracy !== null ? Math.round(accuracy * 100) : null,
        estimated_marks: Math.round(estimatedMarks * 10) / 10,
        potential_gain_marks: Math.round(potentialGain * 10) / 10,
        status,
      };
    });

    const p1Units = enrichedTopics.filter((t) => t.paper_type === 'PAPER_1');
    const p2Units = enrichedTopics.filter((t) => t.paper_type === 'PAPER_2');

    const p1Projected = Math.round(p1Units.reduce((acc, u) => acc + u.estimated_marks, 0));
    const p2Projected = Math.round(p2Units.reduce((acc, u) => acc + u.estimated_marks, 0));
    const totalProjected300 = p1Projected + p2Projected;

    const roiQueue = [...enrichedTopics]
      .sort((a, b) => b.potential_gain_marks - a.potential_gain_marks)
      .slice(0, 6);

    return res.status(200).json({
      projected: {
        paper_1_of_100: p1Projected,
        paper_2_of_200: p2Projected,
        total_of_300: totalProjected300,
        target_marks: 200,
        gap_to_200: Math.max(0, 200 - totalProjected300),
      },
      topics: enrichedTopics,
      patterns: patternRows,
      roi_priority_units: roiQueue,
      recent_attempts: recentAttempts,
    });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Analytics error' });
  }
}
