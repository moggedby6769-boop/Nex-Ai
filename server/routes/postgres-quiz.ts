/**
 * Isolated PostgreSQL implementation of NEX Quiz persistence and AI endpoints.
 * Not mounted until the full backend migration is verified.
 */
import { Router, type Request, type Response } from 'express';
import type { Pool } from 'pg';
import { GoogleGenAI } from '@google/genai';
import { createPostgresRequireAuth } from '../postgres-security.ts';
import { withPostgresTransaction } from '../postgres.ts';

function parseJson(value: unknown, fallback: any) {
  try { return typeof value === 'string' ? JSON.parse(value || '') : value ?? fallback; }
  catch { return fallback; }
}
function geminiKey() {
  if (process.env.NEX_POSTGRES_TEST_MODE === 'true') return undefined;
  return process.env.GEMINI_API_KEY || process.env.API_KEY || process.env.GOOGLE_API_KEY ||
    process.env.GOOGLE_GENAI_API_KEY || process.env.DEFAULT_GEMINI_API_KEY || process.env['Default Gemini API Key'];
}
async function generateText(apiKey: string, prompt: string) {
  const ai = new GoogleGenAI({ apiKey });
  try {
    return await ai.models.generateContent({ model: 'gemini-4-hydrogen', contents: prompt });
  } catch (error: any) {
    const status = Number(error?.status || error?.code || 0);
    if (status !== 429 && !String(error?.message || '').includes('RESOURCE_EXHAUSTED')) throw error;
    return ai.models.generateContent({ model: 'gemini-3.1-flash-lite', contents: prompt });
  }
}
async function generateJson(apiKey: string, prompt: string) {
  const ai = new GoogleGenAI({ apiKey });
  try {
    return await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      config: { responseMimeType: 'application/json' },
      contents: prompt,
    });
  } catch (error: any) {
    const status = Number(error?.status || error?.code || 0);
    if (status !== 429 && !String(error?.message || '').includes('RESOURCE_EXHAUSTED')) throw error;
    return ai.models.generateContent({
      model: 'gemini-3.1-flash-lite',
      config: { responseMimeType: 'application/json' },
      contents: prompt,
    });
  }
}
const OFFLINE_WORDS: Record<string, [string, string, string][]> = {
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
function offlineWords(level: string, existing: Set<string>) {
  return (OFFLINE_WORDS[level] || OFFLINE_WORDS.Beginner)
    .filter(row => !existing.has(row[0].toLowerCase()))
    .map(([word,translation,example]) => ({word,translation,example}));
}

export function createPostgresQuizRouter(pool: Pool) {
  const router = Router();
  router.use(createPostgresRequireAuth(pool));

  router.post('/session', async (req: Request, res: Response) => {
    const userId = Number((req as any).authUser.id);
    const sessionId = String(req.body?.sessionId || '').slice(0, 80);
    const action = String(req.body?.action || 'heartbeat');
    if (!sessionId) return res.status(400).json({ error: 'Session id required.' });
    try {
      if (action === 'start') {
        await pool.query(
          `INSERT INTO quiz_sessions (id,user_id,started_at,last_seen_at) VALUES ($1,$2,NOW()::text,NOW()::text)
           ON CONFLICT (id) DO NOTHING`,
          [sessionId,userId],
        );
      } else {
        const found = await pool.query('SELECT last_seen_at,ended_at FROM quiz_sessions WHERE id = $1 AND user_id = $2 LIMIT 1', [sessionId,userId]);
        if (!found.rows[0]) return res.status(404).json({ error: 'Session not found.' });
        if (!found.rows[0].ended_at) {
          const lastSeen = Date.parse(String(found.rows[0].last_seen_at));
          const seconds = Number.isFinite(lastSeen) ? Math.max(0,Math.min(45,Math.floor((Date.now()-lastSeen)/1000))) : 0;
          await pool.query(
            `UPDATE quiz_sessions SET last_seen_at=NOW()::text,seconds_active=seconds_active+$1,
             ended_at=CASE WHEN $2='end' THEN NOW()::text ELSE ended_at END WHERE id=$3 AND user_id=$4`,
            [seconds,action,sessionId,userId],
          );
        }
      }
      return res.json({ ok: true });
    } catch { return res.status(503).json({ error: 'Quiz session could not be saved.' }); }
  });

  router.post('/events', async (req: Request, res: Response) => {
    const body = req.body || {};
    const type = String(body.type || '').slice(0, 40);
    if (!['lesson_start','question_view','answer','lesson_complete','word_pack','homework_submit','speaking_submit'].includes(type)) {
      return res.status(400).json({ error: 'Invalid event type.' });
    }
    try {
      await pool.query(
        `INSERT INTO quiz_events (user_id,session_id,event_type,level_name,topic,question,selected_answer,correct_answer,is_correct,detail)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [
          Number((req as any).authUser.id),String(body.sessionId || '').slice(0,80) || null,type,
          String(body.level || '').slice(0,40),String(body.topic || '').slice(0,80),
          String(body.question || '').slice(0,500),String(body.selectedAnswer || '').slice(0,300),
          String(body.correctAnswer || '').slice(0,300),typeof body.correct === 'boolean' ? (body.correct ? 1 : 0) : null,
          String(body.detail || '').slice(0,500),
        ],
      );
      return res.json({ ok: true });
    } catch { return res.status(503).json({ error: 'Quiz event could not be saved.' }); }
  });

  router.get('/progress', async (req: Request, res: Response) => {
    const userId = Number((req as any).authUser.id);
    try {
      const [progress, messages, settings] = await Promise.all([
        pool.query('SELECT * FROM quiz_progress WHERE user_id = $1 LIMIT 1',[userId]),
        pool.query('SELECT id,title,body,is_read,created_at FROM quiz_messages WHERE user_id = $1 ORDER BY id DESC LIMIT 30',[userId]),
        pool.query('SELECT learning_language,quiz_onboarding_version FROM users WHERE id=$1 LIMIT 1',[userId]),
      ]);
      const row = progress.rows[0];
      const activity = row ? parseJson(row.activity_json,{}) : {};
      await pool.query(
        `INSERT INTO quiz_progress (user_id,activity_json,last_activity_at,updated_at)
         VALUES ($1,$2,NOW()::text,NOW()::text)
         ON CONFLICT (user_id) DO UPDATE SET last_activity_at=NOW()::text,updated_at=NOW()::text`,
        [userId,JSON.stringify({screen:'Quiz',status:'Active'})],
      );
      return res.json({
        learningLanguage: settings.rows[0]?.learning_language || 'en',
        onboardingVersion: Number(settings.rows[0]?.quiz_onboarding_version || 0),
        progress: row ? {
          xp:Number(row.xp),completed:Number(row.completed),streak:Number(row.streak),unlocked:Number(row.unlocked_level),
          correct:Number(row.correct),total:Number(row.total),words:parseJson(row.words_json,[]),
          missed:parseJson(row.missed_json,[]),done:parseJson(row.done_json,[]),activity,
          lastActivityAt:row.last_activity_at,lastDay:activity.lastDay || null,
        } : null,
        messages:messages.rows.map(m=>({...m,id:Number(m.id),is_read:Boolean(m.is_read)})),
      });
    } catch { return res.status(503).json({ error: 'Quiz progress is temporarily unavailable.' }); }
  });

  router.put('/progress', async (req: Request, res: Response) => {
    const userId = Number((req as any).authUser.id);
    const body = req.body || {};
    const bounded = (value: unknown,max=100000000) => Math.max(0,Math.min(max,Math.floor(Number(value)||0)));
    const words = Array.isArray(body.words) ? body.words.slice(0,15000) : [];
    const missed = Array.isArray(body.missed) ? body.missed.slice(0,15000) : [];
    const done = Array.isArray(body.done) ? body.done.slice(0,5000) : [];
    const activity = body.activity && typeof body.activity === 'object' ? body.activity : {};
    try {
      await pool.query(
        `INSERT INTO quiz_progress
         (user_id,xp,completed,streak,unlocked_level,correct,total,words_json,missed_json,done_json,activity_json,last_activity_at,updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,NOW()::text,NOW()::text)
         ON CONFLICT (user_id) DO UPDATE SET xp=EXCLUDED.xp,completed=EXCLUDED.completed,streak=EXCLUDED.streak,
         unlocked_level=EXCLUDED.unlocked_level,correct=EXCLUDED.correct,total=EXCLUDED.total,
         words_json=EXCLUDED.words_json,missed_json=EXCLUDED.missed_json,done_json=EXCLUDED.done_json,
         activity_json=EXCLUDED.activity_json,last_activity_at=NOW()::text,updated_at=NOW()::text`,
        [userId,bounded(body.xp),bounded(body.completed),bounded(body.streak,10000),bounded(body.unlocked,6),
         bounded(body.correct),bounded(body.total),JSON.stringify(words),JSON.stringify(missed),JSON.stringify(done),JSON.stringify(activity)],
      );
      return res.json({ ok: true, savedAt: new Date().toISOString() });
    } catch { return res.status(503).json({ error: 'Quiz progress could not be saved.' }); }
  });

  router.post('/messages/read', async (req: Request, res: Response) => {
    const userId = Number((req as any).authUser.id);
    const id = Number(req.body?.id);
    try {
      if (Number.isSafeInteger(id) && id > 0) await pool.query('UPDATE quiz_messages SET is_read=1 WHERE id=$1 AND user_id=$2',[id,userId]);
      else await pool.query('UPDATE quiz_messages SET is_read=1 WHERE user_id=$1',[userId]);
      return res.json({ ok: true });
    } catch { return res.status(503).json({ error: 'Quiz messages could not be updated.' }); }
  });

  router.get('/leaderboard', async (req: Request, res: Response) => {
    const userId = Number((req as any).authUser.id);
    try {
      const result = await pool.query(
        `SELECT u.id,u.full_name,u.username,u.avatar_url,qp.xp,qp.completed FROM quiz_progress qp
         JOIN users u ON u.id=qp.user_id WHERE u.status='approved' AND u.role='user'
         ORDER BY qp.xp DESC,qp.completed DESC,u.id ASC LIMIT 50`,
      );
      const rows = result.rows;
      const me = rows.findIndex(row => Number(row.id) === userId);
      return res.json({ leaderboard: rows.map((row,index)=>({...row,id:Number(row.id),rank:index+1,isMe:Number(row.id)===userId})), myRank:me>=0?me+1:null });
    } catch { return res.status(503).json({ error: 'Quiz leaderboard is temporarily unavailable.' }); }
  });

  router.post('/vocabulary/probe', (_req: Request,res: Response) => res.json({ok:true,route:'nex-vocabulary-postgres-v1'}));
  router.get('/vocabulary/status', (_req: Request,res: Response) => res.json({route:'nex-vocabulary-postgres-v1',geminiKeyConfigured:Boolean(geminiKey()),model:'gemini-4-hydrogen'}));

  router.post('/vocabulary', generateVocabulary);
  router.post('/vocabulary/generate', generateVocabulary);
  async function generateVocabulary(req: Request,res: Response) {
    const level = String(req.body?.level || 'Beginner').slice(0,40);
    const existing = new Set<string>((Array.isArray(req.body?.existingWords)?req.body.existingWords:[]).map((w:any)=>String(w||'').trim().toLowerCase()).filter(Boolean));
    try {
      const cached = await pool.query('SELECT word,translation,example FROM quiz_vocabulary_cache WHERE level=$1 ORDER BY id ASC',[level]);
      const unseen = cached.rows.filter(row=>!existing.has(String(row.word).toLowerCase()));
      if (unseen.length) return res.json({words:unseen.slice(0,100),count:Math.min(100,unseen.length),cached:true});
      const apiKey = geminiKey();
      if (!apiKey) {
        const words = offlineWords(level,existing);
        return res.json({words,count:words.length,cached:true,fallback:true,exhausted:words.length===0});
      }
      const exclude = [...new Set([...existing,...cached.rows.map(row=>String(row.word).toLowerCase())])].slice(-150).join(', ');
      const generated = await generateJson(apiKey,
        'Generate 50 original English vocabulary entries for level '+level+'. Return only JSON {"words":[{"word":"...","translation":"Russian","example":"short English sentence"}]}. Use natural Russian translations, no duplicates, no offensive content. Do not repeat: '+exclude);
      const raw = String(generated.text || '').trim();
      let parsed:any;
      try { parsed=JSON.parse(raw); } catch { const match=raw.match(/\{[\s\S]*\}/); if(!match) throw new Error('INVALID_JSON'); parsed=JSON.parse(match[0]); }
      const source = Array.isArray(parsed)?parsed:(parsed.words||parsed.vocabulary||parsed.items);
      const words = Array.isArray(source)?source.filter((w:any)=>w&&typeof w.word==='string'&&w.word.trim()&&typeof w.translation==='string'&&w.translation.trim()).slice(0,100).map((w:any)=>({word:w.word.trim().slice(0,80),translation:w.translation.trim().slice(0,120),example:String(w.example||'').trim().slice(0,240)})):[];
      if(!words.length) throw new Error('EMPTY_WORDS');
      await withPostgresTransaction(pool,async client=>{
        for(const word of words) await client.query('INSERT INTO quiz_vocabulary_cache (level,word,translation,example) VALUES ($1,$2,$3,$4) ON CONFLICT (level,word) DO NOTHING',[level,word.word,word.translation,word.example]);
      });
      const result=[...unseen,...words.filter(w=>!existing.has(w.word.toLowerCase()))];
      const seen=new Set<string>();
      const deduped=result.filter(w=>{const k=w.word.toLowerCase();if(seen.has(k))return false;seen.add(k);return true;}).slice(0,100);
      return res.json({words:deduped,count:deduped.length});
    } catch {
      const fallback=offlineWords(level,existing);
      if(fallback.length) return res.json({words:fallback,count:fallback.length,cached:true,fallback:true});
      return res.status(503).json({error:'Vocabulary generation is temporarily unavailable.'});
    }
  }

  router.post('/practice', async (req: Request,res: Response) => {
    const level=String(req.body?.level||'Beginner').slice(0,40);
    const category=String(req.body?.category||'Vocabulary').slice(0,60);
    const premiumOnly=category.toLowerCase().includes('ielts')||category==='Writing Task 1'||category==='Writing Task 2';
    if(premiumOnly){
      const user=await pool.query('SELECT is_premium FROM users WHERE id=$1',[Number((req as any).authUser.id)]);
      if(!user.rows[0]?.is_premium) return res.status(403).json({error:'Этот учебный модуль доступен в NEX Premium.'});
    }
    try {
      const cached=await pool.query('SELECT questions_json FROM quiz_practice_cache WHERE level=$1 AND category=$2',[level,category]);
      if(cached.rows[0]){
        const questions=parseJson(cached.rows[0].questions_json,[]);
        if(Array.isArray(questions)&&questions.length) return res.json({questions,live:true,cached:true});
      }
      const apiKey=geminiKey();
      if(!apiKey) return res.json({questions:[],live:false});
      const generated=await generateJson(apiKey,
        `Create exactly 10 original English-learning quiz questions for NEX. Return ONLY valid JSON: {"questions":[{"prompt":"...","promptRu":"Russian translation of the task","options":["...","...","...","..."],"answer":0,"note":"Russian explanation","word":"English word","translation":"Russian translation"}]}. Each question must have exactly 4 options and answer must be an integer 0-3. Avoid duplicate questions. Level: ${level}. Topic: ${category}. For Beginner and Elementary, every question MUST include promptRu in natural Russian, use very simple English, Russian answer choices where useful, and Russian explanations. Include at least 5 vocabulary questions with a word and translation field. For higher levels, increase complexity gradually. For Grammar topics, make at least 8 of 10 questions test the grammar point at the requested level, with varied sentence contexts and concise Russian explanations. For Vocabulary topics, include meanings, collocations and usage. For Reading, provide a short self-contained passage inside prompt and comprehension questions. Keep all questions factually and grammatically correct, with exactly one defensible answer. Include a mix of vocabulary, grammar, short reading comprehension and practical situations when the category is general. Do not include offensive or adult content.`);
      const raw=String(generated.text||'');
      const match=raw.match(/\{[\s\S]*\}/);
      if(!match) return res.json({questions:[],live:false});
      const parsed=JSON.parse(match[0]);
      const questions=Array.isArray(parsed.questions)?parsed.questions.filter((q:any)=>typeof q.prompt==='string'&&Array.isArray(q.options)&&q.options.length===4&&Number.isInteger(q.answer)&&q.answer>=0&&q.answer<=3&&typeof q.note==='string').slice(0,10):[];
      if(questions.length) await pool.query('INSERT INTO quiz_practice_cache (level,category,questions_json) VALUES ($1,$2,$3) ON CONFLICT (level,category) DO UPDATE SET questions_json=EXCLUDED.questions_json,created_at=NOW()::text',[level,category,JSON.stringify(questions)]);
      return res.json({questions,live:true,cached:false});
    } catch { return res.json({questions:[],live:false}); }
  });


  router.post('/speaking', async (req: Request,res: Response) => {
    const userId=Number((req as any).authUser.id);
    const language=req.body?.language==='ja'||req.body?.language==='ko'?req.body.language:'en';
    const level=String(req.body?.level||'Beginner').slice(0,40);
    const question=String(req.body?.question||'').trim().slice(0,500);
    const durationSeconds=Math.max(0,Math.min(45,Math.floor(Number(req.body?.durationSeconds)||0)));
    const mimeType=String(req.body?.mimeType||'audio/webm').split(';')[0].toLowerCase();
    const audioBase64=String(req.body?.audioBase64||'').replace(/^data:[^,]+,/,'');
    const allowedMime=['audio/webm','audio/mp4','audio/ogg','audio/wav','audio/mpeg','audio/aac'];
    if(!allowedMime.includes(mimeType)) return res.status(400).json({error:'Формат аудиозаписи не поддерживается. Запиши ответ ещё раз.'});
    if(!audioBase64||audioBase64.length>1700000||!/^[A-Za-z0-9+/]+={0,2}$/.test(audioBase64)) return res.status(400).json({error:'Аудиозапись пустая или слишком большая. Попробуй записать ответ короче.'});
    const audioBytes=Buffer.from(audioBase64,'base64');
    if(audioBytes.length<1000||audioBytes.length>1250000) return res.status(400).json({error:'Проверь запись: она должна содержать разборчивый ответ до 45 секунд.'});
    if(question.length<5) return res.status(400).json({error:'Вопрос Speaking не найден. Открой новый вопрос и попробуй ещё раз.'});
    try {
      const user=await pool.query('SELECT is_premium FROM users WHERE id=$1',[userId]);
      const premium=Boolean(user.rows[0]?.is_premium);
      if(!premium){
        const used=await pool.query("SELECT COUNT(*)::int AS count FROM quiz_events WHERE user_id=$1 AND event_type='speaking_submit' AND created_at::timestamptz::date=CURRENT_DATE",[userId]);
        if(Number(used.rows[0]?.count||0)>=2) return res.status(402).json({error:'Бесплатный лимит — 2 Speaking-проверки в день. NEX Premium открывает больше AI-проверок.'});
      }
      await pool.query("DELETE FROM quiz_speaking_submissions WHERE created_at::timestamptz < NOW()-INTERVAL '30 days'");
      const savedRecording=await pool.query(
        "INSERT INTO quiz_speaking_submissions (user_id,language,level_name,question,mime_type,audio_blob,duration_seconds,analysis_json,teacher_review_consent) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,1) RETURNING id",
        [userId,language,level,question,mimeType,audioBytes,durationSeconds,'{}'],
      );
      const submissionId=Number(savedRecording.rows[0]?.id);
      const apiKey=geminiKey();
      if(!apiKey) return res.status(503).json({error:'Запись сохранена в NEX, но Gemini API key не настроен.'});
      const languageName=language==='ja'?'Japanese':language==='ko'?'Korean':'English';
      const prompt=[
        'You are NEX Speaking examiner and a supportive multilingual language tutor. Listen carefully to the attached audio. First identify the language the learner actually speaks; never assume it matches the course language.',
        'Target language: '+languageName+'. Learner level: '+level+'. Practice question in the target language: '+question,
        'Always reply in Russian. The learner is allowed to answer in Russian while studying Japanese or Korean, especially at beginner level. If the learner answers in Russian, transcribe the Russian speech accurately, understand the intended meaning, briefly explain it in Russian, and provide a natural answer expressing the same meaning in the target language. Do not reject the answer or call the audio unclear merely because it is Russian. For Japanese include kana/kanji and romaji; for Korean use Hangul and a simple pronunciation guide.',
        'If the learner answers in the target language, assess the actual spoken language, pronunciation, clarity, fluency, grammar and vocabulary. If they answer in another language, assess intelligibility and fluency of what they actually said, but do not invent target-language pronunciation or grammar errors. Explain one or two useful ways to express their idea in the target language.',
        'Do not penalize a non-native accent when speech is understandable. Identify a specific pronunciation error only when clearly audible; never invent errors. If audio is genuinely noisy, too short or unclear, lower audioConfidence and explain the limitation rather than guessing.',
        'Set languageMatch true only when the learner actually speaks the target language. detectedLanguage must name the language heard. transcript must preserve the actual words spoken, including Russian. improvedAnswer must be a natural target-language answer; when the learner spoke Russian, translate their meaning into the target language and add pronunciation/reading help plus Russian meaning.',
        'Return ONLY valid JSON with this schema: {"overall":"short Russian summary and explain if Russian answer was understood","detectedLanguage":"language name in Russian","languageMatch":true,"transcript":"what was actually heard","scores":{"pronunciation":0,"fluency":0,"grammar":0,"vocabulary":0,"clarity":0},"strengths":["..."],"issues":[{"category":"произношение/грамматика/лексика/язык","heard":"exact short fragment or sound issue","better":"better target-language form","reason":"Russian explanation"}],"improvedAnswer":"target-language version with reading help and Russian meaning where useful","estimatedLevel":"careful approximate level or insufficient data","nextPractice":"one practical next exercise in Russian","audioConfidence":"high|medium|low"}.',
        'Scores are 0-100 and reflect this short sample only, not an official IELTS/JLPT/TOPIK result. If the answer is in Russian, do not grade Japanese/Korean grammar or pronunciation as if the learner attempted it; score only audible speech clarity and fluency, and state this in overall. Use at most 5 real issues and 3 strengths. Never fabricate a transcript or claim certainty about inaudible details.'
      ].join('\n\n');
      const ai=new GoogleGenAI({apiKey});
      let generated:any;
      try {
        generated=await ai.models.generateContent({model:'gemini-3.8-flash',config:{responseMimeType:'application/json'},contents:[{role:'user',parts:[{text:prompt},{inlineData:{mimeType,data:audioBase64}}]}]});
      } catch(primaryError:any) {
        const status=Number(primaryError?.status||primaryError?.code||0);
        if(![400,404,429].includes(status)&&!String(primaryError?.message||'').includes('RESOURCE_EXHAUSTED')) throw primaryError;
        generated=await ai.models.generateContent({model:'gemini-3.5-flash-lite',config:{responseMimeType:'application/json'},contents:[{role:'user',parts:[{text:prompt},{inlineData:{mimeType,data:audioBase64}}]}]});
      }
      const raw=String(generated.text||'').trim();
      const match=raw.match(/\{[\s\S]*\}/);
      if(!match) throw new Error('Speaking analysis returned invalid JSON');
      const parsed=JSON.parse(match[0]);
      const bounded=(value:any)=>Number.isFinite(Number(value))?Math.max(0,Math.min(100,Math.round(Number(value)))):0;
      const analysis={
        overall:String(parsed.overall||'Запись получена, но ИИ не смог подготовить полный разбор.'),
        detectedLanguage:String(parsed.detectedLanguage||'Не определён'),
        languageMatch:Boolean(parsed.languageMatch),
        transcript:String(parsed.transcript||'').slice(0,2500),
        scores:{pronunciation:bounded(parsed.scores?.pronunciation),fluency:bounded(parsed.scores?.fluency),grammar:bounded(parsed.scores?.grammar),vocabulary:bounded(parsed.scores?.vocabulary),clarity:bounded(parsed.scores?.clarity)},
        strengths:Array.isArray(parsed.strengths)?parsed.strengths.map((item:any)=>String(item).slice(0,300)).slice(0,3):[],
        issues:Array.isArray(parsed.issues)?parsed.issues.slice(0,5).map((item:any)=>({category:String(item.category||'Речь').slice(0,40),heard:String(item.heard||'').slice(0,180),better:String(item.better||'').slice(0,180),reason:String(item.reason||'').slice(0,300)})):[],
        improvedAnswer:String(parsed.improvedAnswer||'').slice(0,1200),
        estimatedLevel:String(parsed.estimatedLevel||'Пока недостаточно данных').slice(0,100),
        nextPractice:String(parsed.nextPractice||'Повтори ответ ещё раз, стараясь говорить полными предложениями.').slice(0,400),
        audioConfidence:['high','medium','low'].includes(parsed.audioConfidence)?parsed.audioConfidence:'medium',
      };
      try {
        await pool.query("UPDATE quiz_speaking_submissions SET analysis_json=$1 WHERE id=$2 AND user_id=$3",[JSON.stringify(analysis),submissionId,userId]);
      } catch(updateError:any) {
        console.warn('[quiz/speaking] Audio was saved but AI analysis metadata could not be attached:',String(updateError?.message||'').slice(0,300));
      }
      await pool.query("INSERT INTO quiz_events (user_id,session_id,event_type,level_name,topic,question,selected_answer,detail) VALUES ($1,NULL,'speaking_submit',$2,$3,$4,$5,$6)",[userId,level,language,question,analysis.transcript.slice(0,500),JSON.stringify(analysis).slice(0,1200)]);
      const usedNow=await pool.query("SELECT COUNT(*)::int AS count FROM quiz_events WHERE user_id=$1 AND event_type='speaking_submit' AND created_at::timestamptz::date=CURRENT_DATE",[userId]);
      return res.json({analysis,live:true,remainingFreeChecks:premium?null:Math.max(0,2-Number(usedNow.rows[0]?.count||0))});
    } catch(error:any) {
      const status=Number(error?.status||error?.code||0);
      const message=String(error?.message||'');
      console.warn('[quiz/speaking] Gemini or audio persistence failed:',status||'no-status',message.slice(0,400));
      if(status===429||message.includes('RESOURCE_EXHAUSTED')) return res.status(429).json({error:'Gemini временно исчерпал лимит запросов. Попробуй позже.'});
      if(status===401||status===403||message.includes('API_KEY_INVALID')||message.includes('PERMISSION_DENIED')) return res.status(503).json({error:'Gemini отклонил API-ключ. Проверь GEMINI_API_KEY в Railway.'});
      if(status===404||message.includes('MODEL_NOT_FOUND')) return res.status(503).json({error:'Gemini не нашёл модель анализа речи. Проверь доступность Gemini 3.8 Flash для этого ключа.'});
      if(status===400) return res.status(400).json({error:'Gemini не принял аудиофайл. Попробуй записать ответ ещё раз.'});
      return res.status(503).json({error:'Speaking не завершил обработку. Подробная причина записана в лог сервера Railway.'});
    }
  });

  router.post('/homework', async (req: Request,res: Response) => {
    const userId=Number((req as any).authUser.id);
    const submission=String(req.body?.submission||'').trim().slice(0,4000);
    const level=String(req.body?.level||'Beginner').slice(0,40);
    const topic=String(req.body?.topic||'General English').slice(0,80);
    if(submission.length<8) return res.status(400).json({error:'Напиши чуть больше, чтобы ИИ мог проверить работу.'});
    try {
      const user=await pool.query('SELECT is_premium FROM users WHERE id=$1',[userId]);
      const premium=Boolean(user.rows[0]?.is_premium);
      if(!premium){
        const used=await pool.query("SELECT COUNT(*)::int AS count FROM quiz_events WHERE user_id=$1 AND event_type='homework_submit' AND created_at::timestamptz::date=CURRENT_DATE",[userId]);
        if(Number(used.rows[0]?.count||0)>=2) return res.status(402).json({error:'Бесплатный лимит — 2 проверки домашнего задания в день. NEX Premium открывает больше проверок.'});
      }
      const apiKey=geminiKey();
      if(!apiKey) return res.status(503).json({error:'AI-проверка сейчас недоступна: серверный Gemini API key не настроен.'});
      const generated=await generateText(apiKey,[
        'You are NEX Homework Coach, an expert but supportive English teacher. Review the learner submission at the stated CEFR level. Reply in Russian for Beginner and Elementary; for higher levels use clear Russian explanations with English examples. Identify actual grammar, vocabulary, spelling, punctuation, word order and task-fulfilment errors. Do not invent errors. Return: 1) short overall assessment, 2) corrected full version, 3) a table-like list of each real error with original, correction and reason, 4) 2-3 focused practice tasks based on the learner\'s mistakes, 5) one encouraging next step, 6) ask exactly one short follow-up question to check understanding and wait for the learner\'s answer. If the text is already correct, say so and suggest a natural improvement. Do not assign an official CEFR or IELTS score. Be specific and educational. Keep under 500 words.',
        'Learner level: '+level+'\\nAssignment/topic: '+topic+'\\nStudent submission:\\n'+submission,
      ].join('\\n\\n'));
      const analysis=String(generated.text||'').trim()||'Не удалось получить разбор. Попробуй отправить работу ещё раз.';
      await pool.query(`INSERT INTO quiz_events (user_id,session_id,event_type,level_name,topic,question,selected_answer,detail)
        VALUES ($1,NULL,'homework_submit',$2,$3,$4,$5,$6)`,[userId,level,topic,submission.slice(0,500),submission,analysis.slice(0,1200)]);
      const usedNow=await pool.query("SELECT COUNT(*)::int AS count FROM quiz_events WHERE user_id=$1 AND event_type='homework_submit' AND created_at::timestamptz::date=CURRENT_DATE",[userId]);
      return res.json({analysis,live:true,remainingFreeChecks:premium?null:Math.max(0,2-Number(usedNow.rows[0]?.count||0))});
    } catch { return res.status(503).json({error:'Не удалось проверить домашнее задание. Попробуй позже.'}); }
  });

  return router;
}
