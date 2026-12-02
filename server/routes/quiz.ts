import { Router } from 'express';
import { GoogleGenAI } from '@google/genai';
import { db } from '../db.ts';
import { requireAuth, type AuthenticatedRequest } from '../security.ts';

export const quizRouter = Router();
quizRouter.use(requireAuth);

function parseJson(value: string, fallback: any) {
  try { return JSON.parse(value || ''); } catch { return fallback; }
}

quizRouter.get('/progress', (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const row = db.prepare('SELECT * FROM quiz_progress WHERE user_id = ?').get(userId) as any;
  const activity = row ? parseJson(row.activity_json, {}) : {};
  db.prepare(`INSERT INTO quiz_progress (user_id, activity_json, last_activity_at, updated_at)
    VALUES (?, ?, datetime('now'), datetime('now'))
    ON CONFLICT(user_id) DO UPDATE SET last_activity_at = datetime('now'), updated_at = datetime('now')`)
    .run(userId, JSON.stringify({ screen: 'Quiz', status: 'Active' }));
  res.json({
    progress: row ? {
      xp: row.xp, completed: row.completed, streak: row.streak, unlocked: row.unlocked_level,
      correct: row.correct, total: row.total, words: parseJson(row.words_json, []),
      missed: parseJson(row.missed_json, []), done: parseJson(row.done_json, []),
      activity, lastActivityAt: row.last_activity_at, lastDay: activity.lastDay || null,
    } : null,
    messages: db.prepare(`SELECT id, title, body, is_read, created_at FROM quiz_messages
      WHERE user_id = ? ORDER BY id DESC LIMIT 30`).all(userId),
  });
});

quizRouter.put('/progress', (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const body = req.body || {};
  const boundedInt = (value: unknown, max = 100000000) => Math.max(0, Math.min(max, Math.floor(Number(value) || 0)));
  const words = Array.isArray(body.words) ? body.words.slice(0, 3000) : [];
  const missed = Array.isArray(body.missed) ? body.missed.slice(0, 3000) : [];
  const done = Array.isArray(body.done) ? body.done.slice(0, 3000) : [];
  const activity = body.activity && typeof body.activity === 'object' ? body.activity : {};
  db.prepare(`INSERT INTO quiz_progress
    (user_id, xp, completed, streak, unlocked_level, correct, total, words_json, missed_json, done_json, activity_json, last_activity_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
    ON CONFLICT(user_id) DO UPDATE SET
      xp=excluded.xp, completed=excluded.completed, streak=excluded.streak,
      unlocked_level=excluded.unlocked_level, correct=excluded.correct, total=excluded.total,
      words_json=excluded.words_json, missed_json=excluded.missed_json, done_json=excluded.done_json,
      activity_json=excluded.activity_json, last_activity_at=datetime('now'), updated_at=datetime('now')`)
    .run(userId, boundedInt(body.xp), boundedInt(body.completed), boundedInt(body.streak, 10000),
      boundedInt(body.unlocked, 6), boundedInt(body.correct), boundedInt(body.total),
      JSON.stringify(words), JSON.stringify(missed), JSON.stringify(done), JSON.stringify(activity));
  res.json({ ok: true, savedAt: new Date().toISOString() });
});

quizRouter.post('/messages/read', (req: AuthenticatedRequest, res) => {
  const id = Number(req.body?.id);
  if (Number.isInteger(id) && id > 0) {
    db.prepare('UPDATE quiz_messages SET is_read = 1 WHERE id = ? AND user_id = ?').run(id, req.authUser!.id);
  } else {
    db.prepare('UPDATE quiz_messages SET is_read = 1 WHERE user_id = ?').run(req.authUser!.id);
  }
  res.json({ ok: true });
});

quizRouter.get('/leaderboard', (req: AuthenticatedRequest, res) => {
  const rows = db.prepare(`SELECT u.id, u.full_name, u.username, u.avatar_url, qp.xp, qp.completed
    FROM quiz_progress qp JOIN users u ON u.id = qp.user_id
    WHERE u.status = 'approved' AND u.role = 'user'
    ORDER BY qp.xp DESC, qp.completed DESC, u.id ASC LIMIT 50`).all() as any[];
  const me = rows.findIndex((row) => row.id === req.authUser!.id);
  res.json({ leaderboard: rows.map((row, index) => ({ ...row, rank: index + 1, isMe: row.id === req.authUser!.id })), myRank: me >= 0 ? me + 1 : null });
});

quizRouter.post('/vocabulary', async (req: AuthenticatedRequest, res) => {
  const level = String(req.body?.level || 'Beginner').slice(0, 40);
  const existingWords = Array.isArray(req.body?.existingWords) ? req.body.existingWords.slice(0, 500).map((w: any) => String(w).toLowerCase()).join(', ') : '';
  const apiKey = process.env.GEMINI_API_KEY || process.env.API_KEY;
  if (!apiKey) return res.status(503).json({ error: 'AI vocabulary generation is not configured on the server.' });
  try {
    const ai = new GoogleGenAI({ apiKey });
    const result = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: 'Create exactly 100 useful, unique English vocabulary words suitable for level ' + level + '. Return ONLY valid JSON: {"words":[{"word":"...","translation":"Russian translation","example":"A short simple English example."}]}. Use natural Russian translations. Avoid duplicates, proper names, offensive words and obscure technical terms. For Beginner use everyday A0-A1 vocabulary; for higher levels gradually use more advanced words. Keep examples short. Do not repeat any of these already saved words: ' + existingWords,
    });
    const raw = String(result.text || '');
    const match = raw.match(/\{[\s\S]*\}/);
    if (!match) return res.status(503).json({ error: 'Could not generate a valid word pack. Try again.' });
    const parsed = JSON.parse(match[0]);
    const words = Array.isArray(parsed.words) ? parsed.words.filter((w: any) =>
      typeof w.word === 'string' && w.word.trim() && typeof w.translation === 'string' && w.translation.trim()
    ).slice(0, 100).map((w: any) => ({
      word: w.word.trim().slice(0, 80), translation: w.translation.trim().slice(0, 120),
      example: String(w.example || '').trim().slice(0, 240),
    })) : [];
    res.json({ words, count: words.length });
  } catch {
    res.status(503).json({ error: 'Word generation is temporarily unavailable. Try again.' });
  }
});

quizRouter.post('/practice', async (req: AuthenticatedRequest, res) => {
  const level = String(req.body?.level || 'Beginner').slice(0, 40);
  const category = String(req.body?.category || 'Vocabulary').slice(0, 60);
  const apiKey = process.env.GEMINI_API_KEY || process.env.API_KEY;
  if (!apiKey) return res.json({ questions: [], live: false });
  try {
    const ai = new GoogleGenAI({ apiKey });
    const result = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: [
        'Create exactly 10 original English-learning quiz questions for NEX. Return ONLY valid JSON: {"questions":[{"prompt":"...","promptRu":"Russian translation of the task","options":["...","...","...","..."],"answer":0,"note":"Russian explanation","word":"English word","translation":"Russian translation"}]}. Each question must have exactly 4 options and answer must be an integer 0-3. Avoid duplicate questions. Level: ' + level + '. Topic: ' + category + '. For Beginner and Elementary, every question MUST include promptRu in natural Russian, use very simple English, Russian answer choices where useful, and Russian explanations. Include at least 5 vocabulary questions with a word and translation field. For higher levels, increase complexity gradually. Include a mix of vocabulary, grammar, short reading comprehension and practical situations. Do not include offensive or adult content.',
      ].join('\n'),
    });
    const raw = String(result.text || '');
    const match = raw.match(/\{[\s\S]*\}/);
    if (!match) return res.json({ questions: [], live: false });
    const parsed = JSON.parse(match[0]);
    const questions = Array.isArray(parsed.questions) ? parsed.questions.filter((q: any) =>
      typeof q.prompt === 'string' && Array.isArray(q.options) && q.options.length === 4 &&
      Number.isInteger(q.answer) && q.answer >= 0 && q.answer <= 3 && typeof q.note === 'string'
    ).slice(0, 10) : [];
    res.json({ questions, live: true });
  } catch {
    res.json({ questions: [], live: false });
  }
});

quizRouter.post('/coach', async (req: AuthenticatedRequest, res) => {
  const question = String(req.body?.message || '').trim().slice(0, 1500);
  const level = String(req.body?.level || 'Beginner').slice(0, 40);
  const context = String(req.body?.context || '').slice(0, 500);
  if (!question) return res.status(400).json({ error: 'Write a question first.' });
  const apiKey = process.env.GEMINI_API_KEY || process.env.API_KEY;
  if (!apiKey) {
    return res.json({ reply: 'Сейчас AI-подключение не настроено на сервере. Но я могу помочь по встроенным подсказкам: напиши слово, перевод или название темы грамматики.' , live: false });
  }
  try {
    const ai = new GoogleGenAI({ apiKey });
    const result = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: [
        'You are NEX English Coach, a patient English tutor. Explain in Russian for A0/A1 beginners unless the learner level says otherwise. Use very simple language, short steps, one clear example, and translations. Never shame the learner. If they ask about a quiz question, explain the method without merely giving unexplained answers. Keep answers under 180 words. Learner level: ' + level + '. Current lesson context: ' + context,
        'Student question: ' + question,
      ].join('\n\n'),
    });
    const reply = String(result.text || '').trim();
    res.json({ reply: reply || 'Попробуй задать вопрос немного по-другому.', live: true });
  } catch (error: any) {
    res.status(503).json({ error: 'AI is temporarily unavailable. Please try again.' });
  }
});
