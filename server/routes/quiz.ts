import { Router } from 'express';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { db } from '../db.ts';
import { requireAuth, type AuthenticatedRequest } from '../security.ts';

export const quizRouter = Router();
quizRouter.use(requireAuth);

db.exec(`
  CREATE TABLE IF NOT EXISTS quiz_vocabulary_cache (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    level TEXT NOT NULL,
    word TEXT NOT NULL,
    translation TEXT NOT NULL,
    example TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(level, word)
  );
  CREATE INDEX IF NOT EXISTS idx_quiz_vocab_cache_level ON quiz_vocabulary_cache(level, id);
  CREATE TABLE IF NOT EXISTS quiz_practice_cache (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    level TEXT NOT NULL,
    category TEXT NOT NULL,
    questions_json TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(level, category)
  );
`);

function parseJson(value: string, fallback: any) {
  try { return JSON.parse(value || ''); } catch { return fallback; }
}

quizRouter.post('/session', (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const sessionId = String(req.body?.sessionId || '').slice(0, 80);
  const action = String(req.body?.action || 'heartbeat');
  if (!sessionId) return res.status(400).json({ error: 'Session id required.' });
  if (action === 'start') {
    db.prepare(`INSERT OR IGNORE INTO quiz_sessions (id, user_id, started_at, last_seen_at) VALUES (?, ?, datetime('now'), datetime('now'))`).run(sessionId, userId);
  } else {
    const row = db.prepare('SELECT last_seen_at, ended_at FROM quiz_sessions WHERE id = ? AND user_id = ?').get(sessionId, userId) as any;
    if (!row) return res.status(404).json({ error: 'Session not found.' });
    if (!row.ended_at) {
      const seconds = Math.max(0, Math.min(45, Math.floor((Date.now() - new Date(String(row.last_seen_at).replace(' ', 'T') + 'Z').getTime()) / 1000)));
      db.prepare(`UPDATE quiz_sessions SET last_seen_at = datetime('now'), seconds_active = seconds_active + ?, ended_at = CASE WHEN ? = 'end' THEN datetime('now') ELSE ended_at END WHERE id = ? AND user_id = ?`).run(seconds, action, sessionId, userId);
    }
  }
  res.json({ ok: true });
});

quizRouter.post('/events', (req: AuthenticatedRequest, res) => {
  const b = req.body || {};
  const type = String(b.type || '').slice(0, 40);
  if (!['lesson_start','question_view','answer','lesson_complete','word_pack','homework_submit','speaking_submit'].includes(type)) return res.status(400).json({ error: 'Invalid event type.' });
  db.prepare(`INSERT INTO quiz_events (user_id, session_id, event_type, level_name, topic, question, selected_answer, correct_answer, is_correct, detail)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      req.authUser!.id, String(b.sessionId || '').slice(0,80) || null, type,
      String(b.level || '').slice(0,40), String(b.topic || '').slice(0,80),
      String(b.question || '').slice(0,500), String(b.selectedAnswer || '').slice(0,300),
      String(b.correctAnswer || '').slice(0,300),
      typeof b.correct === 'boolean' ? (b.correct ? 1 : 0) : null,
      String(b.detail || '').slice(0,500)
    );
  res.json({ ok: true });
});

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
  const words = Array.isArray(body.words) ? body.words.slice(0, 15000) : [];
  const missed = Array.isArray(body.missed) ? body.missed.slice(0, 15000) : [];
  const done = Array.isArray(body.done) ? body.done.slice(0, 5000) : [];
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

const QUIZ_GEMINI_MODEL = 'gemini-3.8-flash';
const QUIZ_FALLBACK_MODEL = 'gemini-3.5-flash-lite';

function getGeminiApiKey(): string | undefined {
  return (
    process.env.GEMINI_API_KEY ||
    process.env.API_KEY ||
    process.env.GOOGLE_API_KEY ||
    process.env.GOOGLE_GENAI_API_KEY ||
    process.env.DEFAULT_GEMINI_API_KEY ||
    process.env['Default Gemini API Key']
  );
}

function createGeminiClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function isQuotaOrRateLimitError(error: any): boolean {
  const status = Number(error?.status || error?.code || 0);
  const msg = String(error?.message || '');
  return status === 429 || msg.includes('RESOURCE_EXHAUSTED') || msg.includes('"code":429');
}

function formatGeminiError(error: any): { status: number; message: string } {
  if (isQuotaOrRateLimitError(error)) {
    return {
      status: 429,
      message:
        'Дневной лимит бесплатных запросов Gemini API исчерпан (429). Попробуй позже или выбери API-ключ с биллингом в Settings > Secrets.',
    };
  }
  const rawStatus = Number(error?.status || error?.code || 0);
  const msg = String(error?.message || '');
  if (rawStatus === 403 || msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED')) {
    return {
      status: 503,
      message: 'Gemini отклонил API-ключ. Проверь, что в Railway переменная GEMINI_API_KEY содержит действующий ключ Google AI Studio.',
    };
  }
  if (rawStatus === 404 || msg.includes('MODEL_NOT_FOUND')) {
    return {
      status: 503,
      message: 'Gemini не нашёл модель для Speaking. Проверь доступность модели в Google AI Studio.',
    };
  }
  if (rawStatus === 400) {
    return {
      status: 400,
      message: 'Gemini не принял аудиоформат или запрос. Попробуй записать ответ ещё раз.',
    };
  }
  return {
    status: 503,
    message: 'Gemini временно не смог обработать аудио. Попробуй ещё раз; подробность ошибки записана в лог сервера.',
  };
}

async function generateWithFallback(
  ai: GoogleGenAI,
  params: {
    contents: string;
    responseMimeType?: string;
  }
) {
  const buildConfig = (model: string) => {
    const config: Record<string, any> = {};
    if (params.responseMimeType) {
      config.responseMimeType = params.responseMimeType;
    }
    if (model === QUIZ_GEMINI_MODEL) {
      config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
    }
    return Object.keys(config).length ? config : undefined;
  };

  try {
    return await ai.models.generateContent({
      model: QUIZ_GEMINI_MODEL,
      config: buildConfig(QUIZ_GEMINI_MODEL),
      contents: params.contents,
    });
  } catch (primaryErr: any) {
    if (!isQuotaOrRateLimitError(primaryErr)) {
      throw primaryErr;
    }
    console.warn(`[quiz] Primary model ${QUIZ_GEMINI_MODEL} hit quota limit (429), trying ${QUIZ_FALLBACK_MODEL}`);
    return await ai.models.generateContent({
      model: QUIZ_FALLBACK_MODEL,
      config: buildConfig(QUIZ_FALLBACK_MODEL),
      contents: params.contents,
    });
  }
}

quizRouter.post('/vocabulary/probe', (_req, res) => {
  res.json({ ok: true, route: 'nex-vocabulary-post-probe-v1' });
});

quizRouter.get('/vocabulary/status', (_req, res) => {
  const apiKey = getGeminiApiKey();
  res.json({ route: 'nex-vocabulary-v4-20261203', geminiKeyConfigured: Boolean(apiKey), model: QUIZ_GEMINI_MODEL });
});


const OFFLINE_VOCABULARY: Record<string, [string, string, string][]> = {
  Beginner: [
    ['apple','яблоко','I eat an apple.'],['book','книга','This is my book.'],['water','вода','I drink water.'],['house','дом','My house is small.'],['friend','друг','He is my friend.'],['family','семья','I love my family.'],['school','школа','We go to school.'],['morning','утро','Good morning!'],['food','еда','The food is good.'],['happy','счастливый','I am happy today.'],['walk','гулять','I walk to school.'],['work','работать','They work every day.'],['small','маленький','It is a small dog.'],['beautiful','красивый','The garden is beautiful.'],['learn','учить','I learn English.'],['listen','слушать','Listen to the teacher.'],['speak','говорить','I speak English.'],['today','сегодня','Today is Monday.'],['tomorrow','завтра','See you tomorrow.'],['always','всегда','She is always kind.']
  ],
  Elementary: [
    ['arrive','прибывать','We arrive at nine.'],['borrow','брать взаймы','Can I borrow your pen?'],['careful','осторожный','Be careful on the road.'],['decide','решать','I need to decide today.'],['different','разный','We have different ideas.'],['early','рано','I get up early.'],['enough','достаточно','We have enough time.'],['healthy','здоровый','Fruit is healthy.'],['invite','приглашать','I will invite my friend.'],['journey','путешествие','The journey was long.'],['message','сообщение','I sent a message.'],['popular','популярный','This song is popular.'],['quiet','тихий','The room is quiet.'],['return','возвращаться','I return home at six.'],['usually','обычно','I usually walk here.'],['weekend','выходные','We relax at the weekend.']
  ],
  'Pre-Intermediate': [
    ['achieve','достигать','She achieved her goal.'],['avoid','избегать','Try to avoid mistakes.'],['behaviour','поведение','His behaviour was polite.'],['challenge','сложная задача','Learning a language is a challenge.'],['compare','сравнивать','Compare these two pictures.'],['develop','развивать','Reading helps develop vocabulary.'],['experience','опыт','It was a useful experience.'],['improve','улучшать','Practice will improve your skills.'],['instead','вместо этого','Let us walk instead.'],['opportunity','возможность','This is a great opportunity.'],['perhaps','возможно','Perhaps she is busy.'],['purpose','цель','What is the purpose of this task?'],['recommend','рекомендовать','I recommend this book.'],['reduce','уменьшать','We should reduce waste.'],['support','поддерживать','Friends support each other.'],['wonder','интересоваться','I wonder why he left.']
  ],
  Intermediate: [
    ['accurate','точный','The report is accurate.'],['approach','подход','We need a different approach.'],['assume','предполагать','Do not assume the answer.'],['benefit','польза','Exercise has many benefits.'],['complex','сложный','It is a complex problem.'],['consequence','последствие','Every choice has a consequence.'],['convince','убеждать','She convinced me to try.'],['efficient','эффективный','This is an efficient method.'],['evidence','доказательство','We need more evidence.'],['maintain','поддерживать','It is hard to maintain focus.'],['occur','происходить','Accidents can occur anywhere.'],['particular','конкретный','I have no particular reason.'],['require','требовать','This task requires patience.'],['significant','значительный','There was a significant change.'],['temporary','временный','The problem is temporary.'],['tend','иметь тенденцию','People tend to learn differently.']
  ],
  'Upper-Intermediate': [
    ['ambiguous','неоднозначный','The instructions were ambiguous.'],['compelling','убедительный','She gave a compelling argument.'],['controversial','спорный','It is a controversial topic.'],['deteriorate','ухудшаться','The situation began to deteriorate.'],['discrepancy','расхождение','We found a discrepancy in the data.'],['inevitable','неизбежный','Change is inevitable.'],['nevertheless','тем не менее','Nevertheless, we continued.'],['preliminary','предварительный','These are preliminary results.'],['reluctant','неохотный','He was reluctant to answer.'],['substantial','значительный','The project needs substantial support.'],['sustainable','устойчивый','We need sustainable solutions.'],['undergo','проходить','The building will undergo repairs.'],['validity','обоснованность','We questioned the validity of the claim.'],['whereas','тогда как','I prefer tea, whereas she likes coffee.'],['widespread','широко распространённый','The issue is widespread.'],['withdraw','отзывать','They decided to withdraw the offer.']
  ],
  'Pre-IELTS': [
    ['allocate','распределять','The school allocated more time to reading.'],['contribute','способствовать','Education contributes to social progress.'],['decline','снижаться','The number began to decline.'],['demonstrate','демонстрировать','The chart demonstrates a clear trend.'],['emerge','появляться','New patterns began to emerge.'],['fluctuate','колебаться','Prices fluctuate throughout the year.'],['implement','внедрять','The city implemented a new policy.'],['indicate','указывать','The figures indicate steady growth.'],['proportion','доля','A large proportion chose this option.'],['relevant','относящийся к делу','Include only relevant information.'],['revenue','доход','The company increased its revenue.'],['stable','стабильный','The rate remained stable.'],['trend','тенденция','The graph shows an upward trend.'],['urban','городской','Urban areas are becoming larger.'],['whereby','посредством чего','They introduced a system whereby users can vote.']
  ],
  IELTS: [
    ['alleviate','облегчать','Public transport can alleviate traffic congestion.'],['detrimental','вредный','Excessive noise is detrimental to sleep.'],['disparity','неравенство','There is a disparity between the two groups.'],['enhance','улучшать','Technology can enhance learning.'],['expenditure','расходы','Government expenditure increased.'],['feasible','осуществимый','The proposal is financially feasible.'],['incentive','стимул','The grant provides an incentive to study.'],['mitigate','смягчать','Trees can mitigate the effects of heat.'],['notion','понятие','The notion is widely debated.'],['obstacle','препятствие','Cost remains a major obstacle.'],['predominant','преобладающий','The predominant view has changed.'],['prohibit','запрещать','The rules prohibit smoking indoors.'],['reinforce','укреплять','The findings reinforce this argument.'],['subsequent','последующий','Subsequent studies confirmed the result.'],['underlying','лежащий в основе','We should address the underlying cause.'],['viable','жизнеспособный','This is a viable alternative.']
  ]
};
function getOfflineVocabulary(level: string, existing: Set<string>) {
  const pool = OFFLINE_VOCABULARY[level] || OFFLINE_VOCABULARY.Beginner;
  return pool
    .filter(([word]) => !existing.has(word.toLowerCase()))
    .map(([word, translation, example]) => ({ word, translation, example }))
    .slice(0, 100);
}

async function generateVocabulary(req: AuthenticatedRequest, res: any) {
  const level = String(req.body?.level || 'Beginner').slice(0, 40);
  const incomingExisting: string[] = Array.isArray(req.body?.existingWords)
    ? req.body.existingWords.map((w: any) => String(w || '').trim().toLowerCase()).filter(Boolean)
    : [];
  const existingSet = new Set<string>(incomingExisting);

  // Serve unseen Gemini-generated words from cache before spending API quota
  const cachedRows = db
    .prepare(`SELECT word, translation, example FROM quiz_vocabulary_cache WHERE level = ? ORDER BY id ASC`)
    .all(level) as { word: string; translation: string; example: string }[];
  const unseenCached = cachedRows.filter((r) => !existingSet.has(r.word.toLowerCase()));
  if (unseenCached.length > 0) {
    const batch = unseenCached.slice(0, 100);
    return res.json({ words: batch, count: batch.length, cached: true });
  }

  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    const fallbackWords = getOfflineVocabulary(level, existingSet);
    return res.json({ words: fallbackWords, count: fallbackWords.length, cached: true, fallback: true, exhausted: fallbackWords.length === 0 });
  }

  const excludeSample = Array.from(new Set([...incomingExisting, ...cachedRows.map((r) => r.word.toLowerCase())]))
    .slice(-150)
    .join(', ');

  try {
    const ai = createGeminiClient(apiKey);
    const result = await generateWithFallback(ai, {
      responseMimeType: 'application/json',
      contents:
        'Generate 50 English vocabulary entries for level ' +
        level +
        '. Return a JSON object with a "words" array. Every item must have string fields "word", "translation" (Russian), and "example" (short English sentence). No markdown or commentary. Use natural Russian translations, avoid duplicates, names, offensive or obscure technical terms. Beginner means everyday A0-A1 words; increase difficulty for higher levels. Do not repeat these saved words: ' +
        excludeSample,
    });
    const raw = String(result.text || '').trim().replace(/^\x60{3}(?:json)?\s*/i, '').replace(/\s*\x60{3}$/i, '');
    let parsed: any;
    try { parsed = JSON.parse(raw); }
    catch {
      const match = raw.match(/\{[\s\S]*\}/);
      if (!match) return res.status(502).json({ error: 'Gemini вернул пустой или некорректный ответ. Попробуй ещё раз.' });
      try { parsed = JSON.parse(match[0]); }
      catch { return res.status(502).json({ error: 'Gemini вернул некорректный JSON. Попробуй ещё раз.' }); }
    }
    const sourceWords = Array.isArray(parsed) ? parsed : (parsed.words || parsed.vocabulary || parsed.items);
    const words = Array.isArray(sourceWords) ? sourceWords.filter((w: any) =>
      w && typeof w.word === 'string' && w.word.trim() && typeof w.translation === 'string' && w.translation.trim()
    ).slice(0, 100).map((w: any) => ({
      word: w.word.trim().slice(0, 80), translation: w.translation.trim().slice(0, 120),
      example: String(w.example || '').trim().slice(0, 240),
    })) : [];
    if (!words.length) return res.status(502).json({ error: 'Gemini ответил, но не прислал слов в нужном формате. Попробуй ещё раз.' });

    const insertCache = db.prepare(
      `INSERT OR IGNORE INTO quiz_vocabulary_cache (level, word, translation, example) VALUES (?, ?, ?, ?)`
    );
    const saveBatch = db.transaction((items: typeof words) => {
      for (const item of items) {
        insertCache.run(level, item.word, item.translation, item.example);
      }
    });
    saveBatch(words);

    const combined = [...unseenCached, ...words.filter((w) => !existingSet.has(w.word.toLowerCase()))];
    const deduped: typeof words = [];
    const seenOut = new Set<string>();
    for (const item of combined) {
      const k = item.word.toLowerCase();
      if (!seenOut.has(k)) {
        seenOut.add(k);
        deduped.push(item);
      }
    }

    res.json({ words: deduped.slice(0, 100), count: deduped.length });
  } catch (error: any) {
    const formatted = formatGeminiError(error);
    console.warn('[quiz/vocabulary] Gemini request failed:', formatted.status, error?.status || '');
    if (unseenCached.length > 0) {
      return res.json({ words: unseenCached, count: unseenCached.length, cached: true });
    }
    const fallbackWords = getOfflineVocabulary(level, existingSet);
    if (fallbackWords.length > 0) {
      return res.json({ words: fallbackWords, count: fallbackWords.length, cached: true, fallback: true, aiError: formatted.message });
    }
    res.status(formatted.status).json({ error: formatted.message });
  }
}

quizRouter.post('/vocabulary', generateVocabulary);
quizRouter.post('/vocabulary/generate', generateVocabulary);
quizRouter.post('/practice', async (req: AuthenticatedRequest, res) => {
  const level = String(req.body?.level || 'Beginner').slice(0, 40);
  const category = String(req.body?.category || 'Vocabulary').slice(0, 60);
  const language = req.body?.language === 'ja' || req.body?.language === 'ko' ? req.body.language : 'en';
  const premiumOnly = category.toLowerCase().includes('ielts') || category === 'Writing Task 1' || category === 'Writing Task 2';
  if (premiumOnly) {
    const user = db.prepare('SELECT is_premium FROM users WHERE id = ?').get(req.authUser!.id) as any;
    if (!user?.is_premium) return res.status(403).json({ error: 'Этот учебный модуль доступен в NEX Premium.' });
  }
  const cachedPractice = db.prepare('SELECT questions_json FROM quiz_practice_cache WHERE level = ? AND category = ?').get(level, category) as any;
  if (cachedPractice) {
    const questions = parseJson(cachedPractice.questions_json, []);
    if (Array.isArray(questions) && questions.length) return res.json({ questions, live: true, cached: true });
  }
  const apiKey = getGeminiApiKey();
  if (!apiKey) return res.json({ questions: [], live: false });
  try {
    const ai = createGeminiClient(apiKey);
    const result = await generateWithFallback(ai, {
      responseMimeType: 'application/json',
      contents: [
        language === 'ja'
          ? 'Create exactly 10 original Japanese-learning quiz questions for NEX. Return ONLY valid JSON: {"questions":[{"prompt":"Russian task instruction with Japanese text where needed","options":["Japanese option","Japanese option","Japanese option","Japanese option"],"answer":0,"note":"Russian explanation","word":"Japanese word","translation":"Russian translation"}]}. Each question must have exactly 4 options and answer must be an integer 0-3. Use correct natural Japanese, appropriate kana/kanji for the requested level, and no romaji-only options. Level: ' + level + '. Topic: ' + category + '. Make the progression accurate for JLPT N5–N1. Include vocabulary, particles, verb forms and practical phrases as appropriate. Keep instructions and explanations in clear Russian, answer options in Japanese, and include word plus Russian translation for vocabulary questions. Avoid duplicates and ensure exactly one defensible answer. Do not include offensive or adult content.'
          : language === 'ko'
          ? 'Create exactly 10 original Korean-learning quiz questions for NEX. Return ONLY valid JSON: {"questions":[{"prompt":"Russian task instruction with Korean text where needed","options":["Korean option","Korean option","Korean option","Korean option"],"answer":0,"note":"Russian explanation","word":"Korean word","translation":"Russian translation"}]}. Each question must have exactly 4 options and answer must be an integer 0-3. Use natural Korean written in Hangul, correct particles and endings, and no romanization-only options. Level: ' + level + '. Topic: ' + category + '. Make the progression accurate for TOPIK 1–5. Include vocabulary, particles, verb endings and practical phrases as appropriate. Keep instructions and explanations in clear Russian, answer options in Korean, and include word plus Russian translation for vocabulary questions. Avoid duplicates and ensure exactly one defensible answer. Do not include offensive or adult content.'
          : 'Create exactly 10 original English-learning quiz questions for NEX. Return ONLY valid JSON: {"questions":[{"prompt":"...","promptRu":"Russian translation of the task","options":["...","...","...","..."],"answer":0,"note":"Russian explanation","word":"English word","translation":"Russian translation"}]}. Each question must have exactly 4 options and answer must be an integer 0-3. Avoid duplicate questions. Level: ' + level + '. Topic: ' + category + '. For Beginner and Elementary, every question MUST include promptRu in natural Russian, use very simple English, Russian answer choices where useful, and Russian explanations. Include at least 5 vocabulary questions with a word and translation field. For higher levels, increase complexity gradually. For Grammar topics, make at least 8 of 10 questions test the grammar point at the requested level, with varied sentence contexts and concise Russian explanations. For Vocabulary topics, include meanings, collocations and usage. For Reading, provide a short self-contained passage inside prompt and comprehension questions. Keep all questions factually and grammatically correct, with exactly one defensible answer. Include a mix of vocabulary, grammar, short reading comprehension and practical situations when the category is general. Do not include offensive or adult content.',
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
    if (questions.length) db.prepare('INSERT OR REPLACE INTO quiz_practice_cache (level, category, questions_json) VALUES (?, ?, ?)').run(level, category, JSON.stringify(questions));
    res.json({ questions, live: true, cached: false });
  } catch (error: any) {
    console.warn('[quiz/practice] Gemini request failed:', error?.status || '', isQuotaOrRateLimitError(error) ? '429 quota' : '');
    res.json({ questions: [], live: false });
  }
});


quizRouter.post('/speaking', async (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const language = req.body?.language === 'ja' || req.body?.language === 'ko' ? req.body.language : 'en';
  const level = String(req.body?.level || 'Beginner').slice(0, 40);
  const question = String(req.body?.question || '').trim().slice(0, 500);
  const mimeType = String(req.body?.mimeType || 'audio/webm').split(';')[0].toLowerCase();
  const audioBase64 = String(req.body?.audioBase64 || '').replace(/^data:[^,]+,/, '');
  const allowedMime = ['audio/webm','audio/mp4','audio/ogg','audio/wav','audio/mpeg','audio/aac'];
  if (!allowedMime.includes(mimeType)) return res.status(400).json({ error: 'Формат аудиозаписи не поддерживается. Запиши ответ ещё раз.' });
  if (!audioBase64 || audioBase64.length > 1700000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(audioBase64)) return res.status(400).json({ error: 'Аудиозапись пустая или слишком большая. Попробуй записать ответ короче.' });
  const audioBytes = Buffer.from(audioBase64, 'base64');
  if (audioBytes.length < 1000 || audioBytes.length > 1250000) return res.status(400).json({ error: 'Проверь запись: она должна содержать разборчивый ответ до 45 секунд.' });
  if (question.length < 5) return res.status(400).json({ error: 'Вопрос Speaking не найден. Открой новый вопрос и попробуй ещё раз.' });
  const user = db.prepare('SELECT is_premium FROM users WHERE id = ?').get(userId) as any;
  const isPremium = Boolean(user?.is_premium);
  if (!isPremium) {
    const usedToday = (db.prepare("SELECT COUNT(*) as count FROM quiz_events WHERE user_id = ? AND event_type = 'speaking_submit' AND date(created_at) = date('now')").get(userId) as any).count || 0;
    if (usedToday >= 2) return res.status(402).json({ error: 'Бесплатный лимит — 2 Speaking-проверки в день. NEX Premium открывает больше AI-проверок.' });
  }
  db.prepare("DELETE FROM quiz_speaking_submissions WHERE created_at < datetime('now', '-30 days')").run();
  const savedRecording = db.prepare(`INSERT INTO quiz_speaking_submissions
    (user_id, language, level_name, question, mime_type, audio_blob, duration_seconds, analysis_json, teacher_review_consent)
    VALUES (?, ?, ?, ?, ?, ?, ?, '{}', 1)`).run(
      userId, language, level, question, mimeType, audioBytes,
      Math.max(0, Math.min(45, Math.floor(Number(req.body?.durationSeconds) || 0)))
    );
  const submissionId = Number(savedRecording.lastInsertRowid);
  const apiKey = getGeminiApiKey();
  if (!apiKey) return res.status(503).json({ error: 'Запись сохранена в NEX, но Gemini API key не настроен.' });
  const languageName = language === 'ja' ? 'Japanese' : language === 'ko' ? 'Korean' : 'English';
  const prompt = [
    'You are NEX Speaking examiner and a supportive multilingual language tutor. Listen carefully to the attached audio. First identify the language the learner actually speaks; never assume it matches the course language.',
    'Target language: ' + languageName + '. Learner level: ' + level + '. Practice question in the target language: ' + question,
    'Always reply in Russian. The learner is allowed to answer in Russian while studying Japanese or Korean, especially at beginner level. If the learner answers in Russian, transcribe the Russian speech accurately, understand the intended meaning, briefly explain it in Russian, and provide a natural answer expressing the same meaning in the target language. Do not reject the answer or call the audio unclear merely because it is Russian. For Japanese include kana/kanji and romaji; for Korean use Hangul and a simple pronunciation guide.',
    'If the learner answers in the target language, assess the actual spoken language, pronunciation, clarity, fluency, grammar and vocabulary. If they answer in another language, assess intelligibility and fluency of what they actually said, but do not invent target-language pronunciation or grammar errors. Explain one or two useful ways to express their idea in the target language.',
    'Do not penalize a non-native accent when speech is understandable. Identify a specific pronunciation error only when clearly audible; never invent errors. If audio is genuinely noisy, too short or unclear, lower audioConfidence and explain the limitation rather than guessing.',
    'Set languageMatch true only when the learner actually speaks the target language. detectedLanguage must name the language heard. transcript must preserve the actual words spoken, including Russian. improvedAnswer must be a natural target-language answer; when the learner spoke Russian, translate their meaning into the target language and add pronunciation/reading help plus Russian meaning.',
    'Return ONLY valid JSON with this schema: {"overall":"short Russian summary and explain if Russian answer was understood","detectedLanguage":"language name in Russian","languageMatch":true,"transcript":"what was actually heard","scores":{"pronunciation":0,"fluency":0,"grammar":0,"vocabulary":0,"clarity":0},"strengths":["..."],"issues":[{"category":"произношение/грамматика/лексика/язык","heard":"exact short fragment or sound issue","better":"better target-language form","reason":"Russian explanation"}],"improvedAnswer":"target-language version with reading help and Russian meaning where useful","estimatedLevel":"careful approximate level or insufficient data","nextPractice":"one practical next exercise in Russian","audioConfidence":"high|medium|low"}.',
    'Scores are 0-100 and reflect this short sample only, not an official IELTS/JLPT/TOPIK result. If the answer is in Russian, do not grade Japanese/Korean grammar or pronunciation as if the learner attempted it; score only audible speech clarity and fluency, and state this in overall. Use at most 5 real issues and 3 strengths. Never fabricate a transcript or claim certainty about inaudible details.'
  ].join('\n\n');
  try {
    const ai = createGeminiClient(apiKey);
    let generated: any;
    try {
      generated = await ai.models.generateContent({ model: 'gemini-3.8-flash', config: { responseMimeType: 'application/json' }, contents: [{ role: 'user', parts: [{ text: prompt }, { inlineData: { mimeType, data: audioBase64 } }] }] });
    } catch (primaryError: any) {
      const status = Number(primaryError?.status || primaryError?.code || 0);
      if (![400,404,429].includes(status) && !String(primaryError?.message || '').includes('RESOURCE_EXHAUSTED')) throw primaryError;
      generated = await ai.models.generateContent({ model: 'gemini-3.5-flash-lite', config: { responseMimeType: 'application/json' }, contents: [{ role: 'user', parts: [{ text: prompt }, { inlineData: { mimeType, data: audioBase64 } }] }] });
    }
    const raw = String(generated.text || '').trim();
    const match = raw.match(/\{[\s\S]*\}/);
    if (!match) throw new Error('Speaking analysis returned invalid JSON');
    const parsed = JSON.parse(match[0]);
    const boundedScore = (value: any) => Number.isFinite(Number(value)) ? Math.max(0, Math.min(100, Math.round(Number(value)))) : 0;
    const analysis = {
      overall: String(parsed.overall || 'Запись получена, но ИИ не смог подготовить полный разбор.'),
      detectedLanguage: String(parsed.detectedLanguage || 'Не определён'),
      languageMatch: Boolean(parsed.languageMatch),
      transcript: String(parsed.transcript || '').slice(0, 2500),
      scores: { pronunciation: boundedScore(parsed.scores?.pronunciation), fluency: boundedScore(parsed.scores?.fluency), grammar: boundedScore(parsed.scores?.grammar), vocabulary: boundedScore(parsed.scores?.vocabulary), clarity: boundedScore(parsed.scores?.clarity) },
      strengths: Array.isArray(parsed.strengths) ? parsed.strengths.map((item: any) => String(item).slice(0, 300)).slice(0, 3) : [],
      issues: Array.isArray(parsed.issues) ? parsed.issues.slice(0, 5).map((item: any) => ({ category: String(item.category || 'Речь').slice(0, 40), heard: String(item.heard || '').slice(0, 180), better: String(item.better || '').slice(0, 180), reason: String(item.reason || '').slice(0, 300) })) : [],
      improvedAnswer: String(parsed.improvedAnswer || '').slice(0, 1200),
      estimatedLevel: String(parsed.estimatedLevel || 'Пока недостаточно данных').slice(0, 100),
      nextPractice: String(parsed.nextPractice || 'Повтори ответ ещё раз, стараясь говорить полными предложениями.').slice(0, 400),
      audioConfidence: ['high','medium','low'].includes(parsed.audioConfidence) ? parsed.audioConfidence : 'medium',
    };
    try {
      db.prepare("UPDATE quiz_speaking_submissions SET analysis_json = ? WHERE id = ? AND user_id = ?").run(JSON.stringify(analysis), submissionId, userId);
    } catch (updateError: any) {
      console.warn('[quiz/speaking] Audio was saved but AI analysis metadata could not be attached:', String(updateError?.message || '').slice(0, 300));
    }
    db.prepare("INSERT INTO quiz_events (user_id, session_id, event_type, level_name, topic, question, selected_answer, detail) VALUES (?, NULL, 'speaking_submit', ?, ?, ?, ?, ?)").run(userId, level, language, question, analysis.transcript.slice(0, 500), JSON.stringify(analysis).slice(0, 1200));
    const usedNow = (db.prepare("SELECT COUNT(*) as count FROM quiz_events WHERE user_id = ? AND event_type = 'speaking_submit' AND date(created_at) = date('now')").get(userId) as any).count || 0;
    return res.json({ analysis, live: true, remainingFreeChecks: isPremium ? null : Math.max(0, 2 - usedNow) });
  } catch (error: any) {
    const formatted = formatGeminiError(error);
    console.warn('[quiz/speaking] Gemini audio analysis failed:', formatted.status, error?.status || error?.code || '', String(error?.message || '').slice(0, 300));
    return res.status(formatted.status).json({ error: formatted.message });
  }
});

quizRouter.post('/homework', async (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const submission = String(req.body?.submission || '').trim().slice(0, 4000);
  const level = String(req.body?.level || 'Beginner').slice(0, 40);
  const topic = String(req.body?.topic || 'General English').slice(0, 80);
  const language = req.body?.language === 'ja' || req.body?.language === 'ko' ? req.body.language : 'en';
  if (submission.length < 8) return res.status(400).json({ error: 'Напиши чуть больше, чтобы ИИ мог проверить работу.' });
  const user = db.prepare('SELECT is_premium FROM users WHERE id = ?').get(userId) as any;
  const isPremium = Boolean(user?.is_premium);
  if (!isPremium) {
    const usedToday = (db.prepare("SELECT COUNT(*) as count FROM quiz_events WHERE user_id = ? AND event_type = 'homework_submit' AND date(created_at) = date('now')").get(userId) as any).count || 0;
    if (usedToday >= 2) return res.status(402).json({ error: 'Бесплатный лимит — 2 проверки домашнего задания в день. NEX Premium открывает больше проверок.' });
  }
  const apiKey = getGeminiApiKey();
  if (!apiKey) return res.status(503).json({ error: 'AI-проверка сейчас недоступна: серверный Gemini API key не настроен.' });
  try {
    const ai = createGeminiClient(apiKey);
    const result = await generateWithFallback(ai, {
      contents: [
        language === 'ja'
          ? 'You are NEX Homework Coach, an expert Japanese teacher. Review the learner submission at the stated JLPT level. Reply in Russian with accurate Japanese examples. Identify only real issues in kana, kanji, particles, grammar, word choice and task fulfilment. Do not invent errors. Return: 1) short assessment, 2) corrected full version, 3) each real error with correction and reason, 4) 2-3 focused practice tasks, 5) one encouraging next step, 6) exactly one short follow-up question. If the text is correct, say so and suggest a natural improvement. Do not claim an official JLPT score. Keep under 500 words.'
          : language === 'ko'
          ? 'You are NEX Homework Coach, an expert Korean teacher. Review the learner submission at the stated TOPIK level. Reply in Russian with accurate Korean examples. Identify only real issues in Hangul, particles, endings, grammar, word choice and task fulfilment. Do not invent errors. Return: 1) short assessment, 2) corrected full version, 3) each real error with correction and reason, 4) 2-3 focused practice tasks, 5) one encouraging next step, 6) exactly one short follow-up question. If the text is correct, say so and suggest a natural improvement. Do not claim an official TOPIK score. Keep under 500 words.'
          : 'You are NEX Homework Coach, an expert but supportive English teacher. Review the learner submission at the stated CEFR level. Reply in Russian for Beginner and Elementary; for higher levels use clear Russian explanations with English examples. Identify actual grammar, vocabulary, spelling, punctuation, word order and task-fulfilment errors. Do not invent errors. Return: 1) short overall assessment, 2) corrected full version, 3) a table-like list of each real error with original, correction and reason, 4) 2-3 focused practice tasks based on the learner\'s mistakes, 5) one encouraging next step, 6) ask exactly one short follow-up question to check understanding and wait for the learner\'s answer. If the text is already correct, say so and suggest a natural improvement. Do not assign an official CEFR or IELTS score. Be specific and educational. Keep under 500 words.',
        'Learner level: ' + level + '\nLearning language: ' + language + '\nAssignment/topic: ' + topic + '\nStudent submission:\n' + submission,
      ].join('\n\n'),
    });
    const analysis = String(result.text || '').trim() || 'Не удалось получить разбор. Попробуй отправить работу ещё раз.';
    db.prepare(`INSERT INTO quiz_events (user_id, session_id, event_type, level_name, topic, question, selected_answer, detail)
      VALUES (?, ?, 'homework_submit', ?, ?, ?, ?, ?)`).run(userId, null, level, topic, submission.slice(0, 500), submission, analysis.slice(0, 1200));
    res.json({ analysis, live: true, remainingFreeChecks: isPremium ? null : Math.max(0, 2 - ((db.prepare("SELECT COUNT(*) as count FROM quiz_events WHERE user_id = ? AND event_type = 'homework_submit' AND date(created_at) = date('now')").get(userId) as any).count || 0)) });
  } catch (error: any) {
    const formatted = formatGeminiError(error);
    console.warn('[quiz/homework] Gemini request failed:', formatted.status, error?.status || '');
    res.status(formatted.status).json({ error: formatted.message });
  }
});
