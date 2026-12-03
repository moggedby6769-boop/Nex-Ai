import React, { useEffect, useMemo, useState } from 'react';
import { apiFetch } from '../lib/api';
import { nexAudio } from '../lib/audioSynth';
import { ArrowLeft, BookOpen, Brain, Check, ChevronRight, Crown, Flame, GraduationCap, Heart, HelpCircle, Home, Languages, Lock, Medal, Sparkles, Star, Swords, Trophy, UserRound, X, Zap } from 'lucide-react';

type Level = { name: string; short: string; band: string; description: string; focus: string; categories: string[] };
type Question = { prompt: string; promptRu?: string; options: string[]; answer: number; note: string; word?: string; translation?: string };
const LEVELS: Level[] = [
  { name: 'Beginner', short: 'A0', band: 'Starter', description: 'Build your first English sentences.', focus: 'Basic words, alphabet, greetings and be-verb.', categories: ['First words', 'Alphabet & spelling', 'Basic grammar', 'Everyday phrases'] },
  { name: 'Elementary', short: 'A1', band: 'Basic', description: 'Talk about yourself and everyday life.', focus: 'Present Simple, common verbs, questions and short texts.', categories: ['Vocabulary', 'Spelling', 'Grammar', 'Reading'] },
  { name: 'Pre-Intermediate', short: 'A2', band: 'Waystage', description: 'Speak about plans, experiences and familiar topics.', focus: 'Past and future, useful phrases, listening and reading.', categories: ['Vocabulary', 'Grammar', 'Reading', 'Listening'] },
  { name: 'Intermediate', short: 'B1', band: 'Independent', description: 'Express opinions and understand longer texts.', focus: 'Tenses, conditionals, phrasal verbs and connected speech.', categories: ['Vocabulary', 'Grammar', 'Reading', 'Listening', 'Writing'] },
  { name: 'Upper-Intermediate', short: 'B2', band: 'Vantage', description: 'Use English confidently in complex situations.', focus: 'Nuance, collocations, complex grammar and academic texts.', categories: ['Advanced vocabulary', 'Grammar', 'Reading', 'Listening', 'Writing'] },
  { name: 'Pre-IELTS', short: 'B2+', band: 'Exam prep', description: 'Learn the skills and strategies before the exam.', focus: 'Task types, timing, paraphrasing and answer analysis.', categories: ['IELTS vocabulary', 'Reading skills', 'Listening skills', 'Writing Task 1', 'Writing Task 2'] },
  { name: 'IELTS', short: 'Exam', band: 'Band 4–9', description: 'Practice exam-style tasks and track your estimated level.', focus: 'Academic vocabulary, all four skills and timed practice.', categories: ['Listening', 'Reading', 'Writing Task 1', 'Writing Task 2', 'Speaking'] },
];
const QUESTIONS: Record<string, Question[]> = {
  'First words': [
    { prompt: 'What does “hello” mean?', promptRu: 'Что означает слово «hello»?', options: ['Пока', 'Привет', 'Спасибо', 'Пожалуйста'], answer: 1, note: 'Hello — универсальное приветствие.', word: 'hello', translation: 'привет' },
    { prompt: 'Choose the correct word: “I ___ a student.”', promptRu: 'Выбери правильное слово: «Я — ученик». Какое слово пропущено?', options: ['am', 'is', 'are', 'be'], answer: 0, note: 'С I используется am.' },
    { prompt: 'What is “apple”?', promptRu: 'Как переводится слово «apple»?', options: ['Книга', 'Яблоко', 'Стол', 'Окно'], answer: 1, note: 'Apple — яблоко.', word: 'apple', translation: 'яблоко' },
  ],
  'Alphabet & spelling': [
    { prompt: 'Choose the correct spelling.', promptRu: 'Выбери слово с правильным написанием.', options: ['Frend', 'Friend', 'Freind', 'Friand'], answer: 1, note: 'Friend — друг.', word: 'friend', translation: 'друг' },
    { prompt: 'Which letter comes after G?', promptRu: 'Какая буква идёт после G?', options: ['F', 'H', 'I', 'J'], answer: 1, note: 'После G идёт H.' },
  ],
  'Basic grammar': [
    { prompt: 'She ___ happy.', promptRu: 'Вставь правильную форму: «Она счастлива».', options: ['am', 'are', 'is', 'be'], answer: 2, note: 'С he/she/it используется is.' },
    { prompt: 'They ___ football every day.', promptRu: 'Вставь правильную форму: «Они играют в футбол каждый день».', options: ['plays', 'play', 'playing', 'played'], answer: 1, note: 'С they в Present Simple используем play.' },
  ],
  'Everyday phrases': [
    { prompt: 'How do you say “Спасибо”?', promptRu: 'Выбери английский перевод слова «Спасибо».', options: ['Sorry', 'Please', 'Thank you', 'Good night'], answer: 2, note: 'Thank you — спасибо.', word: 'thank you', translation: 'спасибо' },
    { prompt: 'Someone says “How are you?” Choose a reply.', promptRu: 'Кто-то спрашивает «Как дела?». Выбери подходящий ответ.', options: ['I am fine, thanks.', 'I am 16 years.', 'Yes, I do.', 'Goodbye yesterday.'], answer: 0, note: 'I am fine, thanks — Хорошо, спасибо.' },
  ],
  Vocabulary: [
    { prompt: 'What does “reliable” mean?', options: ['Надёжный', 'Редкий', 'Шумный', 'Уставший'], answer: 0, note: 'Reliable — надёжный.', word: 'reliable', translation: 'надёжный' },
    { prompt: 'Choose the meaning of “eventually”.', options: ['Случайно', 'В конце концов', 'Немедленно', 'Возможно'], answer: 1, note: 'Eventually — в конце концов.', word: 'eventually', translation: 'в конце концов' },
  ],
  Spelling: [
    { prompt: 'Choose the correct spelling.', options: ['Beautifull', 'Beautiful', 'Beutiful', 'Beautyfull'], answer: 1, note: 'Beautiful — красивый.', word: 'beautiful', translation: 'красивый' },
    { prompt: 'Choose the correct spelling.', options: ['Necessary', 'Neccessary', 'Necesary', 'Neccesary'], answer: 0, note: 'Necessary пишется с одной c и двумя s.', word: 'necessary', translation: 'необходимый' },
  ],
  Grammar: [
    { prompt: 'I have lived here ___ 2020.', options: ['for', 'at', 'since', 'from'], answer: 2, note: 'Since используется с точкой начала периода.' },
    { prompt: 'If I ___ more time, I would travel.', options: ['have', 'had', 'will have', 'has'], answer: 1, note: 'Second Conditional: If + Past Simple, would + verb.' },
  ],
  Reading: [
    { prompt: 'Mia takes the bus because it is cheaper than driving. Why does she take the bus?', options: ['It is faster', 'It costs less', 'She dislikes cars', 'It is more comfortable'], answer: 1, note: 'Cheaper означает «дешевле».' },
    { prompt: 'A city added bike lanes. Cycling increased and traffic noise decreased. What is the main idea?', options: ['Cars were banned', 'Bike lanes may improve city life', 'Cycling became expensive', 'Noise increased'], answer: 1, note: 'Новые велодорожки могут улучшить городскую среду.' },
  ],
  Listening: [
    { prompt: 'Listening practice: “The train leaves at half past six.” When does it leave?', options: ['6:15', '6:30', '6:45', '7:30'], answer: 1, note: 'Half past six — половина седьмого, 6:30.' },
  ],
  Writing: [
    { prompt: 'Choose the best formal opening for an essay.', options: ['Hey guys!', 'This essay will discuss…', 'Wassup?', 'I wanna talk about…'], answer: 1, note: 'This essay will discuss… подходит для нейтрального академического стиля.' },
  ],
  'Advanced vocabulary': [
    { prompt: 'Choose a synonym of “significant”.', options: ['Important', 'Tiny', 'Ordinary', 'Unclear'], answer: 0, note: 'Significant — важный, значительный.', word: 'significant', translation: 'значительный' },
  ],
  'IELTS vocabulary': [
    { prompt: '“The policy was implemented gradually.” Implemented means…', options: ['Cancelled', 'Put into effect', 'Criticised', 'Delayed'], answer: 1, note: 'Implemented — реализован, введён в действие.', word: 'implement', translation: 'реализовывать' },
  ],
  'Reading skills': [
    { prompt: 'Which strategy helps identify the main idea quickly?', options: ['Read every word twice', 'Skim the text for its overall message', 'Only read numbers', 'Ignore the title'], answer: 1, note: 'Skimming помогает быстро понять общую идею текста.' },
  ],
  'Listening skills': [
    { prompt: 'In IELTS Listening, what should you do before the audio starts?', options: ['Read the questions and predict answers', 'Close the question paper', 'Write a full essay', 'Translate every word'], answer: 0, note: 'Используй время до аудио, чтобы прочитать вопросы и предсказать тип ответа.' },
  ],
  'Writing Task 1': [
    { prompt: 'Which verb is useful for describing a rising trend?', options: ['Declined', 'Increased', 'Disappeared', 'Doubted'], answer: 1, note: 'Increased — увеличился; подходит для описания роста на графике.' },
  ],
  'Writing Task 2': [
    { prompt: 'Choose a suitable academic phrase.', options: ['A lot of people think', 'It is widely argued that', 'Everyone knows', 'I wanna say'], answer: 1, note: 'It is widely argued that — более академичная формулировка.' },
  ],
  Speaking: [
    { prompt: 'Which answer best develops an IELTS Speaking response?', options: ['Yes.', 'No.', 'Give an answer, a reason and an example.', 'Repeat the question only.'], answer: 2, note: 'Развивай ответ: мнение, причина и пример.' },
  ],
};
type Word = { word: string; translation: string; date: string; example?: string; level?: string };
type Saved = { pet?: { id: string; name: string }; xp: number; completed: number; streak: number; lastDay?: string; activityDays: string[]; unlocked: number; done: string[]; words: Word[]; missed: string[]; achievements: string[]; correct: number; total: number };
const KEY = 'nex-quiz-progress-v2';
const empty: Saved = { xp: 0, completed: 0, streak: 0, activityDays: [], unlocked: 0, done: [], words: [], missed: [], achievements: [], correct: 0, total: 0 };
type Tab = 'home' | 'levels' | 'leaderboard' | 'profile' | 'words' | 'assistant' | 'premium' | 'lesson';
export function NEXQuizView({ onExit }: { onExit: () => void }) {
  const [data, setData] = useState<Saved>(() => { try { return { ...empty, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return empty; } });
  const [tab, setTab] = useState<Tab>('home');
  const [levelIndex, setLevelIndex] = useState(0);
  const [category, setCategory] = useState('First words');
  const [qIndex, setQIndex] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [chatInput, setChatInput] = useState('');
  const [chat, setChat] = useState<{ role: 'ai' | 'user'; text: string }[]>([{ role: 'ai', text: 'Hi! I’m your NEX English coach. Ask me about a word, grammar rule or test question. I can explain it in simple steps.' }]);
  const [touchX, setTouchX] = useState<number | null>(null);
  const [showExit, setShowExit] = useState(false);
  const [taskDismissed, setTaskDismissed] = useState(false);
  const [syncReady, setSyncReady] = useState(false);
  const [teacherMessages, setTeacherMessages] = useState<any[]>([]);
  const [showTeacherInbox, setShowTeacherInbox] = useState(false);
  const [questionHelp, setQuestionHelp] = useState('');
  const [coachBusy, setCoachBusy] = useState(false);
  const [customQuestions, setCustomQuestions] = useState<Question[] | null>(null);
  const [loadingLesson, setLoadingLesson] = useState(false);
  const [leaderboardRows, setLeaderboardRows] = useState<any[]>([]);
  const [generatingWords, setGeneratingWords] = useState(false);
  const [wordProgress, setWordProgress] = useState('');
  const [wordLevelIndex, setWordLevelIndex] = useState(0);
  const [wordError, setWordError] = useState('');
  const [myRank, setMyRank] = useState<number | null>(null);
  const [sessionId] = useState(() => 'quiz-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 9));
  const [isExiting, setIsExiting] = useState(false);
  const [celebrationMessage, setCelebrationMessage] = useState('');
  const [premiumNotice, setPremiumNotice] = useState(false);
  const [lessonAnswers, setLessonAnswers] = useState<boolean[]>([]);
  const [lastResult, setLastResult] = useState<{ score: number; total: number; label: string } | null>(null);
  const activeLevel = LEVELS[levelIndex];
  const currentQuestions = customQuestions?.length ? customQuestions : (QUESTIONS[category] || QUESTIONS.Vocabulary);
  const question = currentQuestions[qIndex];
  const xpPercent = data.xp % 100;
  const band = data.completed < 3 ? 'Not assessed' : data.correct / Math.max(1, data.total) >= .85 ? '6.5–7.5 (rough)' : data.correct / Math.max(1, data.total) >= .65 ? '5.5–6.5 (rough)' : 'Below 5.5 (rough)';
  const trackEvent = (type: string, details: Record<string, unknown> = {}) => {
    apiFetch('/api/quiz/events', { method: 'POST', body: JSON.stringify({ type, sessionId, level: activeLevel.name, topic: category, ...details }) }).catch(() => {});
  };
  useEffect(() => {
    apiFetch('/api/quiz/session', { method: 'POST', body: JSON.stringify({ sessionId, action: 'start' }) }).catch(() => {});
    const heartbeat = window.setInterval(() => {
      apiFetch('/api/quiz/session', { method: 'POST', body: JSON.stringify({ sessionId, action: 'heartbeat' }) }).catch(() => {});
    }, 20000);
    return () => {
      window.clearInterval(heartbeat);
      apiFetch('/api/quiz/session', { method: 'POST', body: JSON.stringify({ sessionId, action: 'end' }) }).catch(() => {});
    };
  }, [sessionId]);
  useEffect(() => {
    let active = true;
    apiFetch('/api/quiz/progress').then((result) => {
      if (!active) return;
      if (result.progress) {
        const p = result.progress;
        setData((local) => ({
          ...local, xp: Math.max(local.xp, p.xp || 0), completed: Math.max(local.completed, p.completed || 0),
          streak: Math.max(local.streak, p.streak || 0), unlocked: Math.max(local.unlocked, p.unlocked || 0),
          correct: Math.max(local.correct, p.correct || 0), total: Math.max(local.total, p.total || 0),
          words: [...new Map([...(local.words || []), ...(p.words || [])].map(w => [(w.level || 'Beginner') + ':' + w.word.toLowerCase(), w])).values()],
          missed: [...new Set([...(local.missed || []), ...(p.missed || [])])],
          done: [...new Set([...(local.done || []), ...(p.done || [])])], lastDay: p.lastDay || local.lastDay, activityDays: [...new Set([...(local.activityDays || []), ...(p.activity?.activityDays || [])])].slice(-365),
        }));
      }
      setTeacherMessages(result.messages || []);
      setSyncReady(true);
    }).catch(() => setSyncReady(true));
    return () => { active = false; };
  }, []);
  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(data));
    if (!syncReady) return;
    apiFetch('/api/quiz/progress', {
      method: 'PUT',
      body: JSON.stringify({ ...data, activity: { screen: tab, level: activeLevel.name, topic: category, status: tab === 'lesson' ? 'Completing a lesson' : tab === 'assistant' ? 'Using English Coach' : 'Studying', question: tab === 'lesson' ? question?.prompt : '' , questionIndex: tab === 'lesson' ? qIndex + 1 : 0, lastDay: data.lastDay || null, activityDays: data.activityDays || [] } }),
    }).catch(() => {});
  }, [data, syncReady, tab, levelIndex, category, qIndex]);
  useEffect(() => {
    const timer = window.setInterval(() => {
      apiFetch('/api/quiz/progress').then((result) => { setTeacherMessages(result.messages || []); if ((result.messages || []).some((m: any) => !m.is_read)) setShowTeacherInbox(true); }).catch(() => {});
    }, 12000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    if (tab !== 'leaderboard') return;
    apiFetch('/api/quiz/leaderboard').then((result) => {
      setLeaderboardRows(result.leaderboard || []);
      setMyRank(result.myRank ?? null);
    }).catch(() => {});
  }, [tab, data.xp]);
  useEffect(() => { const old = document.body.style.overflow; document.body.style.overflow = 'hidden'; return () => { document.body.style.overflow = old; }; }, []);
  const beginLesson = async (cat: string, idx = levelIndex) => {
    setLevelIndex(idx); setCategory(cat); setQIndex(0); setPicked(null); setLessonAnswers([]); setQuestionHelp(''); setCustomQuestions(null);
    trackEvent('lesson_start', { level: LEVELS[idx].name, topic: cat, detail: cat });
    setLoadingLesson(true); setTab('lesson');
    try {
      const generated = await apiFetch('/api/quiz/practice', {
        method: 'POST',
        body: JSON.stringify({ level: LEVELS[idx].name, category: cat }),
      });
      if (Array.isArray(generated.questions) && generated.questions.length >= 3) { setCustomQuestions(generated.questions); trackEvent('question_view', { question: generated.questions[0].prompt }); } else if (QUESTIONS[cat]?.[0]) trackEvent('question_view', { question: QUESTIONS[cat][0].prompt });
    } catch {}
    finally { setLoadingLesson(false); }
  };
  const finishRound = (answers: boolean[], total: number, label: string) => {
    const score = answers.filter(Boolean).length;
    trackEvent('lesson_complete', { detail: score + '/' + total + ' correct' });
    const bonus = score === total ? 30 : score / total >= 0.8 ? 15 : 0;
    setCelebrationMessage(score === total ? 'Идеально! +30 бонусных XP. Так держать! 🌟' : score / total >= 0.8 ? 'Отличная работа! +15 бонусных XP. 🚀' : score / total >= 0.6 ? 'Хороший прогресс! Ошибки помогают учиться. 💪' : 'Не сдавайся! Попроси Помощник ИИ объяснить ошибки. ❤️');
    apiFetch('/api/quiz/coach', { method: 'POST', body: JSON.stringify({ level: LEVELS[levelIndex].name, context: label, message: 'Ученик завершил занятие: ' + score + ' правильных из ' + total + '. Напиши короткое персональное ободряющее сообщение на русском, отметь конкретный прогресс и дай один простой совет на следующий урок. Не обещай награды.' }) }).then((r) => { if (r.reply) setCelebrationMessage((prev) => prev + ' ' + r.reply); }).catch(() => {});
    const now = new Date();
    const today = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
    const yesterdayDate = new Date(now); yesterdayDate.setDate(now.getDate() - 1);
    const yesterday = [yesterdayDate.getFullYear(), String(yesterdayDate.getMonth() + 1).padStart(2, '0'), String(yesterdayDate.getDate()).padStart(2, '0')].join('-');
    setLastResult({ score, total, label });
    setData(prev => {
      const key = LEVELS[levelIndex].name + ':' + label;
      const done = prev.done.includes(key) ? prev.done : [...prev.done, key];
      const nextUnlocked = score / total >= .6 ? Math.min(LEVELS.length - 1, Math.max(prev.unlocked, levelIndex + 1)) : prev.unlocked;
      const achievements = new Set(prev.achievements);
      if (prev.completed === 0) achievements.add('first');
      if (score === total) achievements.add('perfect');
      if (done.length >= 5) achievements.add('five');
      const streak = prev.lastDay === today ? prev.streak : prev.lastDay === yesterday ? prev.streak + 1 : 1;
      const activityDays = [...new Set([...(prev.activityDays || []), today])].slice(-365);
      return { ...prev, activityDays, xp: prev.xp + score * 20 + 10 + bonus, completed: prev.completed + 1, streak, lastDay: today, unlocked: nextUnlocked, done, achievements: [...achievements], correct: prev.correct + score, total: prev.total + total };
    });
    setTab('home');
  };
  const selectOption = (idx: number) => {
    if (picked !== null) return;
    setPicked(idx);
    const correct = idx === question.answer;
    if (correct) nexAudio.playChime('gift'); else nexAudio.playReceiveSound();
    trackEvent('answer', { question: question.prompt, selectedAnswer: question.options[idx], correctAnswer: question.options[question.answer], correct, detail: question.word ? question.word + ' — ' + (question.translation || '') : '' });
    const next = [...lessonAnswers, correct];
    setLessonAnswers(next);
    if (question.word && !correct) setData(p => ({ ...p, missed: p.missed.includes(question.word!) ? p.missed : [...p.missed, question.word!] }));
    if (question.word && !data.words.some(w => w.word === question.word)) setData(p => ({ ...p, words: [...p.words, { word: question.word!, translation: question.translation || '', date: new Date().toISOString() }] }));
    window.setTimeout(() => {
      if (qIndex + 1 >= currentQuestions.length) finishRound(next, currentQuestions.length, category);
      else { setQIndex(i => i + 1); setPicked(null); setQuestionHelp(''); trackEvent('question_view', { question: currentQuestions[qIndex + 1]?.prompt || '' }); }
    }, 1000);
  };
  const sendCoach = async (override?: string) => {
    trackEvent('coach_question', { question: (override || chatInput).slice(0, 500) });
    const prompt = (override || chatInput).trim();
    if (!prompt || coachBusy) return;
    setChat(prev => [...prev, { role: 'user', text: prompt }]);
    setChatInput('');
    setCoachBusy(true);
    try {
      const result = await apiFetch('/api/quiz/coach', {
        method: 'POST',
        body: JSON.stringify({ message: prompt, level: activeLevel.name, context: category + ': ' + (question?.prompt || '') }),
      });
      setChat(prev => [...prev, { role: 'ai', text: result.reply || 'Давай попробуем ещё раз.' }]);
    } catch {
      setChat(prev => [...prev, { role: 'ai', text: 'Не удалось подключиться к AI. Проверь интернет и попробуй ещё раз.' }]);
    } finally { setCoachBusy(false); }
  };
  const askQuestionHelp = async (mode: 'translate' | 'hint') => {
    trackEvent(mode === 'translate' ? 'translation' : 'hint', { question: question?.prompt || '' });
    setQuestionHelp('Готовлю объяснение…');
    try {
      const message = mode === 'translate'
        ? 'Переведи задание на русский и объясни, что нужно сделать: ' + question.prompt + '. Варианты: ' + question.options.join(' / ')
        : 'Дай простую подсказку, как решить задание, не называя сразу ответ: ' + question.prompt + '. Варианты: ' + question.options.join(' / ');
      const result = await apiFetch('/api/quiz/coach', { method: 'POST', body: JSON.stringify({ message, level: activeLevel.name, context: category }) });
      setQuestionHelp(result.reply || 'Попробуй ещё раз.');
    } catch { setQuestionHelp('Подсказка сейчас недоступна. Попробуй ещё раз.'); }
  };
  const markTeacherMessageRead = async (id: number) => {
    try {
      await apiFetch('/api/quiz/messages/read', { method: 'POST', body: JSON.stringify({ id }) });
      setTeacherMessages(prev => prev.map(m => m.id === id ? { ...m, is_read: 1 } : m));
    } catch {}
  };
  const shareBattle = async () => { const url = window.location.origin; try { if (navigator.share) await navigator.share({ title: 'NEX Quiz', text: 'Join me in NEX Quiz!', url }); else await navigator.clipboard.writeText(url); } catch {} };
  const onStartTouch = (e: React.TouchEvent) => setTouchX(e.changedTouches[0]?.clientX ?? null);
  const exitQuiz = () => { setShowExit(false); setIsExiting(true); nexAudio.playReceiveSound(); window.setTimeout(() => onExit(), 280); };
  const onEndTouch = (e: React.TouchEvent) => { if (touchX !== null && Math.abs(e.changedTouches[0].clientX - touchX) > 115) { if (tab === 'lesson' || tab === 'assistant' || tab === 'words') setTab('home'); else setShowExit(true); } setTouchX(null); };
  const homeworkCategory = data.missed.length ? 'Vocabulary' : (LEVELS[data.unlocked].categories.find(c => c.toLowerCase().includes('grammar')) || LEVELS[data.unlocked].categories[0]);
  const nav = [{ id: 'home' as Tab, label: 'Главная', icon: Home }, { id: 'levels' as Tab, label: 'Уровни', icon: BookOpen }, { id: 'premium' as Tab, label: 'Premium', icon: Crown }, { id: 'leaderboard' as Tab, label: 'Рейтинг', icon: Trophy }, { id: 'profile' as Tab, label: 'Профиль', icon: UserRound }];
  const weekActivity = Array.from({ length: 7 }, (_, index) => { const d = new Date(); d.setDate(d.getDate() - (6 - index)); const key = [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-'); return { key, label: ['Вс','Пн','Вт','Ср','Чт','Пт','Сб'][d.getDay()], active: (data.activityDays || []).includes(key) }; });
  const addWord = (word: string, translation: string) => setData(p => p.words.some(w => w.word === word) ? p : { ...p, words: [...p.words, { word, translation, date: new Date().toISOString() }] });
  const renderHome = () => <div className="space-y-5">
    <section className="relative overflow-hidden rounded-[30px] border border-violet-300/20 bg-gradient-to-br from-[#29245b] via-[#171d42] to-[#103d4a] p-5 shadow-[0_18px_60px_rgba(76,55,180,.18)] sm:p-7">
      <div className="pointer-events-none absolute -right-12 -top-16 h-52 w-52 rounded-full bg-fuchsia-400/20 blur-3xl"/>
      <div className="relative">
        <div className="flex items-center justify-between gap-3"><div><div className="text-[10px] font-bold uppercase tracking-[.24em] text-cyan-200">ТВОЙ ПУТЬ В АНГЛИЙСКОМ</div><h1 className="mt-2 text-3xl font-black tracking-tight">Учись каждый день<span className="text-cyan-200">.</span></h1><p className="mt-1 text-sm text-white/60">Начни с простых заданий. ИИ поможет, если будет сложно.</p></div><div className="grid h-14 w-14 place-items-center rounded-2xl border border-white/15 bg-white/10 text-3xl shadow-lg">✦</div></div>
        <div className="mt-6 flex items-end justify-between"><div><div className="text-xs text-white/55">Текущий уровень</div><div className="mt-1 text-xl font-extrabold">{LEVELS[data.unlocked].name}</div></div><div className="text-right"><div className="text-2xl font-black text-cyan-100">{data.xp} <span className="text-xs">XP</span></div><div className="text-[10px] text-white/45">Всего опыта</div></div></div>
        <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-black/25"><div className="h-full rounded-full bg-gradient-to-r from-fuchsia-300 via-violet-300 to-cyan-200 transition-all duration-700" style={{ width: xpPercent + '%' }}/></div>
        <div className="mt-2 flex items-center justify-between text-[10px] text-white/45"><span>{xpPercent}/100 XP до следующей награды</span><span>{data.streak} дней подряд 🔥</span></div>
        <div className="mt-5 grid grid-cols-2 gap-2"><div className="rounded-2xl border border-white/10 bg-white/[0.08] p-3"><div className="text-xl font-black">{data.completed}</div><div className="text-[10px] text-white/50">Уроков пройдено</div></div><div className="rounded-2xl border border-white/10 bg-white/[0.08] p-3"><div className="text-xl font-black">{data.words.length}</div><div className="text-[10px] text-white/50">Слов в словаре</div></div></div>
      </div>
    </section>
    <section className="relative overflow-hidden rounded-[24px] border border-orange-300/20 bg-gradient-to-br from-[#382014] via-[#24182a] to-[#17172b] p-4 shadow-[0_12px_40px_rgba(249,115,22,.10)]"><div className="pointer-events-none absolute -right-6 -top-8 h-28 w-28 rounded-full bg-orange-400/15 blur-2xl"/><div className="relative flex items-center gap-3"><div className="grid h-14 w-14 place-items-center rounded-2xl border border-orange-200/20 bg-orange-300/10 text-3xl shadow-[0_0_28px_rgba(251,146,60,.18)]">🔥</div><div className="min-w-0 flex-1"><div className="text-[10px] font-bold uppercase tracking-[.2em] text-orange-200/70">DAILY STREAK</div><div className="mt-0.5 text-2xl font-black">{data.streak} {data.streak === 1 ? 'день' : 'дней'} подряд</div><div className="text-[11px] text-white/50">Занимайся каждый день, чтобы сохранить серию</div></div><div className="text-right"><div className="text-xl font-black text-orange-200">{(data.activityDays || []).length}</div><div className="text-[9px] text-white/35">дней всего</div></div></div><div className="relative mt-4 grid grid-cols-7 gap-2">{weekActivity.map(day=><div key={day.key} className="text-center"><div className={`mx-auto grid h-8 w-8 place-items-center rounded-xl border text-sm transition ${day.active?'border-orange-200/40 bg-orange-300/20 text-orange-100 shadow-[0_0_16px_rgba(251,146,60,.16)]':'border-white/10 bg-white/[0.04] text-white/25'}`}>{day.active?'🔥':'·'}</div><div className="mt-1 text-[9px] text-white/40">{day.label}</div></div>)}</div></section>
    <button onClick={() => setTab('premium')} className="group relative flex w-full items-center gap-3 overflow-hidden rounded-2xl border border-amber-200/20 bg-gradient-to-r from-[#3a2b16] via-[#2a2034] to-[#17182d] p-4 text-left"><div className="absolute inset-y-0 right-0 w-28 bg-amber-300/10 blur-2xl"/><span className="relative grid h-11 w-11 place-items-center rounded-xl bg-gradient-to-br from-amber-200 to-orange-400 text-[#25172a]"><Crown size={22}/></span><span className="relative min-w-0 flex-1"><strong className="block text-sm">NEX Premium</strong><span className="text-xs text-white/55">AI-инструменты, новые режимы и бонусы</span></span><span className="relative rounded-full bg-amber-200/15 px-2.5 py-1 text-[9px] font-black text-amber-100">SOON</span><ChevronRight className="relative" size={18}/></button>
    {celebrationMessage && <section className="rounded-2xl border border-emerald-300/20 bg-gradient-to-r from-emerald-400/10 to-cyan-300/10 p-4"><div className="flex items-center gap-2"><span className="text-xl">🎉</span><strong className="text-sm">Отличная работа!</strong></div><p className="mt-2 text-sm text-white/75">{celebrationMessage}</p></section>}
    <button onClick={() => beginLesson(LEVELS[data.unlocked].categories[0], data.unlocked)} className="group flex w-full items-center justify-between rounded-2xl bg-gradient-to-r from-violet-600 via-indigo-500 to-cyan-500 p-4 text-left shadow-[0_12px_35px_rgba(91,74,220,.25)] transition-all duration-300 hover:scale-[1.01] active:scale-[.98]"><span className="flex items-center gap-3"><span className="grid h-12 w-12 place-items-center rounded-xl bg-white/15 text-white"><GraduationCap size={25}/></span><span><strong className="block text-base">Начать первый урок</strong><span className="mt-0.5 block text-xs text-white/75">Пошагово · с переводом · с ИИ-помощью</span></span></span><ChevronRight className="transition-transform group-hover:translate-x-1"/></button>
    <button onClick={() => setShowTeacherInbox(true)} className="flex w-full items-center gap-3 rounded-2xl border border-amber-300/20 bg-amber-300/[0.07] p-4 text-left transition hover:bg-amber-300/15"><span className="grid h-10 w-10 place-items-center rounded-xl bg-amber-300/15 text-xl">✉️</span><span className="min-w-0 flex-1"><strong className="block text-sm">Сообщения учителя</strong><span className="text-xs text-white/55">{teacherMessages.filter(m => !m.is_read).length ? teacherMessages.filter(m => !m.is_read).length + ' непрочитанных сообщений' : 'Новых сообщений нет'}</span></span><ChevronRight size={18}/></button>
    {!taskDismissed && <section className="rounded-[24px] border border-violet-300/15 bg-violet-300/[0.06] p-5">
      <div className="flex items-center justify-between"><div className="flex items-center gap-2 text-sm font-bold"><Sparkles size={17} className="text-violet-200"/> План занятий от NEX</div><span className="rounded-full bg-violet-300/10 px-2.5 py-1 text-[10px] font-bold text-violet-200">СЕГОДНЯ</span></div>
      <p className="mt-3 text-sm leading-relaxed text-white/70">{data.missed.length ? 'Повтори слова, в которых ошибся, и пройди упражнение: ' + homeworkCategory + ' — повторение слов.' : 'Пройди один урок уровня ' + LEVELS[data.unlocked].name + ' и добавь новые слова в словарь.'}</p>
      <div className="mt-4 flex gap-2"><button onClick={() => beginLesson(homeworkCategory, data.unlocked)} className="flex-1 rounded-xl bg-violet-500 py-3 text-sm font-bold">Начать занятие</button><button onClick={() => setTaskDismissed(v => !v)} className="rounded-xl border border-white/10 px-4 text-xs text-white/55">{taskDismissed ? 'Показать' : 'Позже'}</button></div>
    </section>}
    {data.missed.length > 0 && <button onClick={() => beginLesson('Vocabulary', data.unlocked)} className="flex w-full items-center gap-3 rounded-2xl border border-rose-300/20 bg-rose-300/[0.07] p-4 text-left transition hover:bg-rose-300/10"><span className="grid h-10 w-10 place-items-center rounded-xl bg-rose-300/15 text-xl">↻</span><span className="min-w-0 flex-1"><strong className="block text-sm">Нужно повторить</strong><span className="text-xs text-white/50">{data.missed.length} слов или вопросов требуют повторения</span></span><ChevronRight size={18}/></button>}
    <div className="grid grid-cols-2 gap-3">
      <button onClick={() => setTab('words')} className="rounded-2xl border border-white/10 bg-white/[0.04] p-4 text-left"><div className="flex items-center gap-2 text-sm font-bold"><BookOpen size={17} className="text-cyan-200"/> Мой словарь</div><div className="mt-2 text-2xl font-black">{data.words.length}</div><div className="text-xs text-white/40">Сохранённые слова</div></button>
      <button onClick={() => setTab('assistant')} className="rounded-2xl border border-white/10 bg-white/[0.04] p-4 text-left"><div className="flex items-center gap-2 text-sm font-bold"><Brain size={17} className="text-violet-200"/> ИИ-помощник</div><div className="mt-2 text-sm font-semibold">Нужна помощь?</div><div className="text-xs text-white/40">Спроси о любом задании</div></button>
    </div>
    <section className="rounded-2xl border border-white/10 bg-white/[0.035] p-5"><div className="flex items-center justify-between"><div className="font-bold">Продолжить обучение</div><button onClick={() => setTab('levels')} className="text-xs text-violet-200">Все уровни</button></div><div className="mt-3 flex items-center gap-3"><div className="grid h-11 w-11 place-items-center rounded-xl bg-gradient-to-br from-violet-500 to-indigo-500"><GraduationCap size={21}/></div><div className="flex-1"><div className="text-sm font-bold">{LEVELS[data.unlocked].name}</div><div className="text-xs text-white/45">{LEVELS[data.unlocked].description}</div></div><button onClick={() => setTab('levels')} className="rounded-xl bg-white/10 p-2"><ChevronRight size={18}/></button></div></section>
    {!taskDismissed && <div className="text-center text-[11px] text-white/35">Немного практики каждый день — большой результат.</div>}
  </div>;
  const renderLevels = () => <div className="space-y-4"><div><div className="text-[10px] font-bold uppercase tracking-[.25em] text-violet-200">ТВОЯ ПРОГРАММА</div><h1 className="mt-1 text-3xl font-black">Выбери уровень</h1><div className="rounded-2xl border border-cyan-300/15 bg-cyan-300/[0.06] p-3 text-xs leading-relaxed text-cyan-50/80">Не знаешь английский? Нажми Beginner. Задания будут объясняться по-русски, а ИИ поможет с каждым вопросом.</div><p className="mt-1 text-sm text-white/45">Выбери тему ниже. Начинай с первого уровня — сложность будет расти постепенно.</p></div><div className="space-y-3">{LEVELS.map((lv,i)=>{const locked=i>data.unlocked;const current=i===data.unlocked;const done=i<data.unlocked;return <section key={lv.name} className={`overflow-hidden rounded-2xl border ${current?'border-violet-300/30 bg-violet-300/[0.08]':done?'border-emerald-300/15 bg-emerald-300/[0.035]':'border-white/10 bg-white/[0.025]'}`}><div className="flex items-center gap-3 p-4"><div className={`grid h-12 w-12 place-items-center rounded-2xl ${done?'bg-emerald-400/15 text-emerald-200':current?'bg-violet-400/20 text-violet-100':'bg-white/5 text-white/30'}`}>{done?<Check size={22}/>:locked?<Lock size={20}/>:<Star size={22}/>}</div><div className="min-w-0 flex-1"><div className="flex items-center gap-2"><h3 className="font-bold">{lv.name}</h3><span className="rounded-md bg-white/5 px-1.5 py-0.5 text-[9px] font-bold text-white/40">{lv.short}</span></div><p className="mt-0.5 text-xs text-white/45">{lv.description}</p></div><div className="text-right text-[10px] text-white/35">{done?'Completed':current?'In progress':'Locked'}</div></div>{!locked&&<div className="border-t border-white/5 px-4 pb-4 pt-3"><p className="mb-3 text-xs text-white/45">{lv.focus}</p><div className="grid grid-cols-2 gap-2">{lv.categories.map(cat=><button key={cat} onClick={()=>beginLesson(cat,i)} className="flex items-center justify-between rounded-xl border border-white/10 bg-black/15 px-3 py-3 text-left text-xs font-semibold text-white/80 hover:bg-white/10"><span>{cat}</span><ChevronRight size={14} className="text-white/35"/></button>)}</div></div>}</section>;})}</div></div>;
  const renderLeaderboard = () => <div className="space-y-4"><div className="text-center"><div className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-amber-300/10 text-amber-200"><Trophy size={30}/></div><h1 className="mt-3 text-3xl font-black">Leaderboard</h1><p className="mt-1 text-sm text-white/45">Real NEX learners · synced across accounts</p></div><div className="rounded-2xl border border-amber-300/15 bg-amber-300/[0.05] p-4"><div className="flex items-center gap-3"><Crown className="text-amber-200"/><div className="flex-1"><div className="font-bold">Твоё место</div><div className="text-xs text-white/40">{myRank ? 'Среди учеников NEX' : 'Пройди первый урок, чтобы попасть в рейтинг'}</div></div><div className="text-xl font-black text-amber-200">{myRank ? '#'+myRank : '—'}</div></div></div><div className="space-y-2">{leaderboardRows.length===0?<div className="rounded-2xl border border-white/10 p-5 text-center text-xs text-white/45">Пока нет результатов. Стань первым, кто пройдёт урок!</div>:leaderboardRows.map((u:any)=><div key={u.id} className={`flex items-center gap-3 rounded-2xl border p-3 ${u.isMe?'border-violet-300/30 bg-violet-300/10':'border-white/10 bg-white/[0.04]'}`}><div className="grid h-9 w-9 place-items-center rounded-xl bg-white/10 text-sm font-black">{u.rank}</div><div className="min-w-0 flex-1"><div className="truncate text-sm font-bold">{u.isMe?'You':u.full_name}</div><div className="text-[10px] text-white/40">@{u.username} · {u.completed||0} lessons</div></div><div className="text-sm font-black text-amber-200">{u.xp||0} XP</div></div>)}</div><div className="rounded-2xl border border-white/10 bg-white/[0.035] p-5 text-center"><div className="text-4xl">⚔️</div><h3 className="mt-2 font-bold">Пригласить друга</h3><p className="mt-1 text-xs leading-relaxed text-white/45">Учитесь вместе и сравнивайте результаты.</p><button onClick={shareBattle} className="mt-4 w-full rounded-xl bg-gradient-to-r from-violet-600 to-indigo-500 py-3 text-sm font-bold">Invite a friend</button></div></div>;
  const renderProfile = () => <div className="space-y-5"><div className="rounded-[26px] border border-violet-300/15 bg-gradient-to-r from-violet-500/15 to-cyan-400/10 p-5"><div className="text-[10px] font-bold uppercase tracking-[.22em] text-violet-200">ТВОЙ ПРОФИЛЬ</div><h1 className="mt-1 text-2xl font-black">Ученик NEX</h1><p className="mt-1 text-xs text-white/45">Level {data.unlocked+1} · {LEVELS[data.unlocked].name}</p></div><div className="grid grid-cols-2 gap-3">{[{label:'Слов в словаре',value:data.words.length,icon:BookOpen},{label:'Уроков завершено',value:data.completed,icon:Check},{label:'Правильных ответов',value:data.correct,icon:Zap},{label:'Достижения',value:data.achievements.length,icon:Medal}].map(x=>{const Icon=x.icon;return <div key={x.label} className="rounded-2xl border border-white/10 bg-white/[0.04] p-4"><Icon size={18} className="text-violet-200"/><div className="mt-2 text-2xl font-black">{x.value}</div><div className="text-xs text-white/40">{x.label}</div></div>;})}</div><div className="rounded-2xl border border-white/10 bg-white/[0.04] p-5"><div className="text-sm font-bold">Твой уровень английского</div><div className="mt-2 text-2xl font-black text-cyan-200">{data.completed>=3?LEVELS[Math.min(data.unlocked,5)].short:'Пока не определён'}</div><p className="mt-1 text-xs leading-relaxed text-white/40">Based on completed in-app exercises. This is not an official CEFR result.</p><div className="mt-4 border-t border-white/5 pt-4"><div className="text-xs text-white/45">Rough IELTS practice indicator</div><div className="mt-1 text-xl font-bold">{band}</div><p className="mt-1 text-[11px] text-white/35">Not an official IELTS band score. A valid estimate needs full timed tests in all four skills.</p></div></div><div className="rounded-2xl border border-white/10 bg-white/[0.04] p-5"><div className="font-bold">Achievements</div><div className="mt-3 grid grid-cols-3 gap-2">{[{id:'first',name:'First lesson',emoji:'🌱'},{id:'perfect',name:'Perfect score',emoji:'💎'},{id:'five',name:'5 lessons',emoji:'🏅'}].map(a=><div key={a.id} className={`rounded-xl border p-3 text-center ${data.achievements.includes(a.id)?'border-amber-300/20 bg-amber-300/10':'border-white/5 opacity-35'}`}><div className="text-2xl">{a.emoji}</div><div className="mt-1 text-[10px] font-semibold">{a.name}</div></div>)}</div></div><button onClick={()=>setTab('words')} className="flex w-full items-center justify-between rounded-2xl border border-white/10 bg-white/[0.04] p-4 text-sm font-bold">Мой словарь <ChevronRight size={17}/></button></div>;
  const renderWords = () => {
    const selectedWordLevel = LEVELS[wordLevelIndex]?.name || LEVELS[0].name;
    const levelWords = data.words.filter((w) => (w.level || LEVELS[0].name) === selectedWordLevel);
    return <div className="space-y-4">
      <button onClick={() => setTab('home')} className="flex items-center gap-2 text-xs text-white/45"><ArrowLeft size={15}/> На главную</button>
      <div><h1 className="text-3xl font-black">Мой словарь</h1><p className="mt-1 text-sm text-white/45">Отдельная база слов для каждого уровня, с переводом и примерами.</p></div>
      <div className="rounded-2xl border border-violet-300/20 bg-gradient-to-r from-violet-500/15 to-cyan-400/10 p-4">
        <div className="flex items-start justify-between gap-3"><div><div className="text-sm font-bold">Словарь · {selectedWordLevel}</div><div className="mt-1 text-xs text-white/50">Цель — 1 000 уникальных слов для этого уровня.</div></div><div className="text-2xl font-black text-cyan-100">{levelWords.length}</div></div>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-black/20"><div className="h-full rounded-full bg-gradient-to-r from-violet-400 to-cyan-300" style={{width:Math.min(100,levelWords.length/10)+'%'}}/></div>
        <div className="mt-1 flex justify-between text-[10px] text-white/40"><span>{Math.min(100,Math.round(levelWords.length/10))}% заполнено</span><span>{levelWords.length} / 1 000</span></div>
        <button disabled={generatingWords || levelWords.length >= 1000} onClick={async()=>{
          setGeneratingWords(true);setWordError('');setWordProgress('Проверяем подключение к серверу…');
          try {
            const status = await apiFetch('/api/quiz/vocabulary/status');
            if (status?.route !== 'nex-vocabulary-v3-20261203') {
              throw new Error('Версия клиента и сервера не совпадает. Обнови Preview из ветки nex-fixes. Код клиента: v3-20261203.');
            }
            if (!status?.geminiKeyConfigured) {
              throw new Error('Сервер NEX запущен, но Gemini API-ключ не подключён к серверу. Нужен Secret с именем GEMINI_API_KEY в настройках проекта.');
            }
            setWordProgress('Проверяем POST-запрос Preview…');
            const postProbe = await apiFetch('/api/quiz/vocabulary/probe', { method: 'POST', body: JSON.stringify({ check: true }) });
            if (postProbe?.route !== 'nex-vocabulary-post-probe-v1') {
              throw new Error('POST-проверка сервера не пройдена. Preview не вернул ожидаемый JSON-ответ.');
            }
            setWordProgress('POST работает. Готовим первый пакет слов…');
            const collected: Word[] = [];
            let generationDiagnostic = '';
            let attempts = 0;
            while (levelWords.length + collected.length < 1000 && attempts < 40) {
              attempts += 1;
              const existing = [...levelWords, ...collected].map(w=>w.word);
              setWordProgress('Генерируем пакет ' + attempts + ' из 40… Загружаем небольшими пакетами.');
              let result: any = null;
              let lastGenerationError = '';
              for (let retry = 1; retry <= 3; retry++) {
                const controller = new AbortController();
                const timeoutId = window.setTimeout(() => controller.abort(), 90000);
                try {
                  setWordProgress('Пакет ' + attempts + ': запрос к ИИ, попытка ' + retry + ' из 3…');
                  result = await apiFetch('/api/quiz/vocabulary/generate',{method:'POST',body:JSON.stringify({level:selectedWordLevel,existingWords:existing}),signal:controller.signal});
                  if (Array.isArray(result?.words) && result.words.length > 0) break;
                  lastGenerationError = 'ИИ вернул пустой список слов.';
                } catch (retryError: any) {
                  lastGenerationError = retryError?.name === 'AbortError' ? 'Превышено время ожидания ответа ИИ.' : (retryError?.message || 'Временная ошибка API.');
                } finally { window.clearTimeout(timeoutId); }
                if (retry < 3) await new Promise(resolve => window.setTimeout(resolve, 1200 * retry));
              }
              if (!Array.isArray(result?.words) || result.words.length === 0) {
                throw new Error(lastGenerationError + ' Уже сохранённые слова остались на месте. Нажми продолжить позже.');
              }
              const seen = new Set([...levelWords,...collected].map(w=>w.word.toLowerCase()));
              const returnedWords = Array.isArray(result.words) ? result.words : [];
              const fresh = returnedWords.filter((w:any)=>w.word && w.translation && !seen.has(String(w.word).toLowerCase())).map((w:any)=>({...w,date:new Date().toISOString(),level:selectedWordLevel}));
              collected.push(...fresh);
              if (fresh.length) setData(p=>({...p,words:[...p.words,...fresh]}));
              setWordProgress('Пакет ' + attempts + ': добавлено ' + fresh.length + ' новых слов. Всего в этой загрузке: ' + collected.length + '.');
              trackEvent('word_pack',{level:selectedWordLevel,detail:fresh.length+' новых слов'});
              if (!fresh.length) {
                generationDiagnostic = 'ИИ прислал только повторяющиеся слова. Уже сохранённые слова не удалены. Нажми кнопку ещё раз, чтобы продолжить.';
                break;
              }
            }
            if (generationDiagnostic) setWordError(generationDiagnostic);
            else if (levelWords.length + collected.length < 1000) setWordError('Добавлено '+collected.length+' слов. Для продолжения нажми кнопку ещё раз.');
          } catch(err:any) { setWordError(err?.name === 'AbortError' ? 'Сервер не ответил за 90 секунд. Попробуй ещё раз — уже добавленные ранее слова сохраняются.' : (err.message || 'Не удалось загрузить слова. Проверь подключение ИИ на сервере.')); }
          finally { setGeneratingWords(false); setWordProgress(''); }
        }} className="mt-3 w-full rounded-xl bg-gradient-to-r from-violet-600 to-indigo-500 py-3 text-xs font-bold disabled:opacity-50">{generatingWords?'Загружаем словарь… это может занять несколько минут':levelWords.length>=1000?'Цель достигнута · 1 000 слов':'Заполнить словарь до 1 000 слов'}</button>
        {generatingWords&&<p className="mt-2 text-xs text-cyan-100/80">{wordProgress}</p>}{wordError&&<p className="mt-2 text-xs text-amber-200">{wordError}</p>}
        <p className="mt-2 text-[10px] text-white/35">Слова создаются наборами, проверяются на повторы и сохраняются в аккаунте. Для генерации нужен настроенный AI-ключ сервера.</p>
      </div>
      <div className="flex gap-2 overflow-x-auto pb-1">{LEVELS.map((level,i)=><button key={level.name} onClick={()=>setWordLevelIndex(i)} className={`shrink-0 rounded-xl px-3 py-2 text-[11px] font-bold ${selectedWordLevel===level.name?'bg-violet-500 text-white':'bg-white/5 text-white/50'}`}>{level.short}</button>)}</div>
      {levelWords.length===0?<div className="rounded-2xl border border-white/10 p-6 text-center text-sm text-white/45">В этом уровне пока нет сохранённых слов. Нажми «Заполнить словарь».</div>:<div className="space-y-2">{levelWords.map(w=><div key={w.word} className="flex items-start gap-3 rounded-2xl border border-white/10 bg-white/[0.04] p-4"><div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-cyan-300/10 text-cyan-200"><Languages size={19}/></div><div className="min-w-0 flex-1"><div className="font-bold">{w.word}</div><div className="text-xs text-cyan-100/70">{w.translation}</div>{w.example&&<div className="mt-1 text-xs italic text-white/45">{w.example}</div>}</div><button onClick={()=>setData(p=>({...p,words:p.words.filter(x=>x.word!==w.word||x.level!==w.level),missed:p.missed.filter(x=>x!==w.word)}))} className="rounded-lg p-2 text-white/35"><X size={16}/></button></div>)}</div>}
    </div>;
  };
  const renderPremium = () => <div className="space-y-5"><button onClick={() => setTab('home')} className="flex items-center gap-2 text-xs text-white/45"><ArrowLeft size={15}/> На главную</button><section className="relative overflow-hidden rounded-[30px] border border-amber-200/20 bg-gradient-to-br from-[#4a2b16] via-[#28203a] to-[#101b31] p-6"><div className="absolute -right-12 -top-12 h-48 w-48 rounded-full bg-amber-300/20 blur-3xl"/><div className="relative"><div className="flex items-center gap-2 text-[10px] font-black tracking-[.25em] text-amber-100"><Crown size={15}/> NEX MEMBERSHIP</div><h1 className="mt-3 text-4xl font-black">NEX <span className="text-amber-200">Premium</span></h1><p className="mt-2 max-w-sm text-sm leading-relaxed text-white/65">Больше практики, умнее AI и персональный путь к свободному английскому.</p><div className="mt-5 flex flex-wrap gap-2"><span className="rounded-full border border-amber-100/20 bg-amber-100/10 px-3 py-1.5 text-[10px] font-bold text-amber-100">AI POWER</span><span className="rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-[10px] font-bold text-white/65">EXCLUSIVE PERKS</span></div></div></section><div className="grid grid-cols-2 gap-3">{[{icon:Brain,title:'AI Tutor+',desc:'Подробные объяснения, проверка текста и персональные упражнения'},{icon:GraduationCap,title:'IELTS Studio',desc:'Практика Speaking, Writing и разбор ошибок'},{icon:Flame,title:'Streak rewards',desc:'Особые серии занятий, значки и сезонные награды'},{icon:Sparkles,title:'Smart learning',desc:'Персональный план и повторение сложных тем'}].map(item=>{const Icon=item.icon;return <div key={item.title} className="rounded-2xl border border-white/10 bg-white/[0.045] p-4"><Icon size={20} className="text-amber-200"/><div className="mt-3 text-sm font-bold">{item.title}</div><p className="mt-1 text-[11px] leading-relaxed text-white/45">{item.desc}</p></div>;})}</div><section className="rounded-2xl border border-amber-200/20 bg-amber-100/[0.05] p-5"><div className="flex items-center justify-between"><div><div className="text-lg font-black">Premium membership</div><div className="mt-1 text-xs text-white/45">Платёжная система ещё не подключена</div></div><Crown className="text-amber-200" size={26}/></div><div className="mt-4 space-y-2 text-xs text-white/70"><div>✓ Расширенные режимы NEX AI</div><div>✓ Персональные учебные планы</div><div>✓ Эксклюзивные темы и награды</div><div>✓ Дополнительная аналитика прогресса</div></div><button onClick={()=>setPremiumNotice(true)} className="mt-5 w-full rounded-xl bg-gradient-to-r from-amber-300 to-orange-400 py-3 text-sm font-black text-[#26172a]">{premiumNotice?'Ты в списке раннего доступа ✓':'Получить уведомление о запуске'}</button>{premiumNotice&&<p className="mt-2 text-center text-[10px] text-amber-100/65">Это локальная отметка в Preview, уведомление пока не отправляется.</p>}</section><p className="text-center text-[10px] leading-relaxed text-white/30">Premium-функции показаны как концепт. Подписка и оплата станут доступны только после подключения безопасной платёжной системы.</p></div>;
  const renderAssistant = () => <div className="flex min-h-[70vh] flex-col"><div className="mb-4 flex items-center gap-3"><button onClick={()=>setTab('home')} className="rounded-xl bg-white/5 p-2"><ArrowLeft size={17}/></button><div><h1 className="text-xl font-black">ИИ-помощник NEX</h1><p className="text-xs text-white/40">Объяснит слова, грамматику и задания простым языком.</p></div></div><div className="mb-3 flex flex-wrap gap-2">{[{label:'Проверь мой текст',prompt:'Я хочу, чтобы ты проверил мой английский текст. Попроси меня отправить его, затем исправь ошибки и объясни главные исправления.'},{label:'Объясни грамматику',prompt:'Объясни мне одну важную тему английской грамматики простыми словами, с примерами и мини-тестом.'},{label:'Speaking practice',prompt:'Давай проведём короткую разговорную практику на английском. Задавай по одному вопросу, оценивай мой ответ мягко и исправляй ошибки.'},{label:'Мой план обучения',prompt:'Составь реалистичный план изучения английского на 7 дней с короткими ежедневными заданиями.'}].map(x=><button key={x.label} onClick={()=>sendCoach(x.prompt)} className="rounded-full border border-violet-300/20 bg-violet-300/[0.08] px-3 py-2 text-[10px] font-semibold text-violet-100">{x.label}</button>)}</div><div className="flex-1 space-y-3 overflow-y-auto pb-4">{chat.map((m,i)=><div key={i} className={`max-w-[88%] rounded-2xl p-4 text-sm leading-relaxed ${m.role==='user'?'ml-auto bg-violet-500/25':'border border-white/10 bg-white/[0.05]'}`}>{m.text}</div>)}</div><div className="flex gap-2 border-t border-white/10 pt-3"><input value={chatInput} onChange={e=>setChatInput(e.target.value)} onKeyDown={e=>e.key==='Enter'&&sendCoach()} placeholder="Напиши слово или вопрос по заданию…" className="min-w-0 flex-1 rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm outline-none"/><button onClick={() => sendCoach()} disabled={coachBusy} className="rounded-xl bg-violet-500 px-4 font-bold disabled:opacity-50">{coachBusy ? '…' : 'Отправить'}</button></div><p className="mt-2 text-[10px] text-white/30">NEX Coach отвечает через серверную AI-интеграцию, если ключ модели настроен.</p></div>;
  const renderLesson = () => loadingLesson ? <div className="mx-auto flex min-h-[55vh] max-w-xl flex-col items-center justify-center text-center"><div className="grid h-16 w-16 animate-pulse place-items-center rounded-2xl bg-gradient-to-br from-violet-500/30 to-cyan-400/20 text-3xl">✦</div><h2 className="mt-4 text-xl font-black">Готовим твоё занятие…</h2><p className="mt-2 text-xs text-white/45">ИИ подбирает упражнения для уровня {activeLevel.name}.</p><button onClick={()=>setTab('levels')} className="mt-5 rounded-xl bg-white/10 px-4 py-2 text-xs">К уровням</button></div> : <div className="mx-auto max-w-xl"><button onClick={()=>setTab('levels')} className="mb-6 flex items-center gap-2 text-xs text-white/45"><X size={16}/> Exit lesson</button><div className="mb-3 flex items-center justify-between"><span className="text-xs font-bold text-violet-200">{LEVELS[levelIndex].name} · {category}</span><span className="text-xs text-white/45">{qIndex+1}/{currentQuestions.length}</span></div><div className="mb-7 h-2 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-gradient-to-r from-violet-500 to-cyan-300" style={{width:((qIndex+1)/currentQuestions.length*100)+'%'}}/></div><div className="rounded-[26px] border border-white/10 bg-white/[0.045] p-5 sm:p-7"><div className="text-[10px] font-bold uppercase tracking-[.2em] text-cyan-200">ВЫБЕРИ ПРАВИЛЬНЫЙ ОТВЕТ</div><h2 className="mt-3 text-2xl font-black leading-snug">{question.prompt}</h2>{levelIndex <= 1 && question.promptRu && <p className="mt-2 rounded-xl bg-cyan-300/[0.07] px-3 py-2 text-sm leading-relaxed text-cyan-100/80">{question.promptRu}</p>}<div className="mt-6 space-y-2">{question.options.map((option,i)=><button key={option} disabled={picked!==null} onClick={()=>selectOption(i)} className={`flex w-full items-center gap-3 rounded-xl border p-4 text-left text-sm font-semibold transition ${picked===null?'border-white/10 bg-white/[0.03] hover:bg-white/10':i===question.answer?'border-emerald-300/40 bg-emerald-300/10':picked===i?'border-rose-300/40 bg-rose-300/10':'border-white/5 opacity-50'}`}><span className="grid h-7 w-7 place-items-center rounded-lg bg-white/5 text-xs">{String.fromCharCode(65+i)}</span><span className="flex-1">{option}</span>{picked!==null&&i===question.answer&&<Check size={17} className="text-emerald-200"/>}</button>)}</div>{picked!==null&&<div className="mt-4 rounded-xl bg-white/5 p-3 text-xs leading-relaxed text-white/70">{question.note}</div>}<div className="mt-4 flex flex-wrap gap-2"><button onClick={()=>askQuestionHelp('translate')} className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs font-semibold text-cyan-100">Перевести задание</button><button onClick={()=>askQuestionHelp('hint')} className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs font-semibold text-violet-200"><HelpCircle size={14} className="mr-1 inline"/>Объяснить</button><button onClick={()=>{setChatInput('Объясни тему: '+category);setTab('assistant');}} className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs font-semibold">Спросить Coach</button></div>{questionHelp && <div className="mt-3 rounded-xl border border-cyan-300/15 bg-cyan-300/[0.07] p-3 text-xs leading-relaxed text-cyan-50/90">{questionHelp}</div>}</div></div>;
  return <div onTouchStart={onStartTouch} onTouchEnd={onEndTouch} className={"nex-quiz-view fixed inset-0 z-[100] flex flex-col overflow-hidden bg-[#080914] text-white transition-all duration-300 ease-in-out " + (isExiting ? "translate-y-5 scale-[.98] opacity-0" : "translate-y-0 scale-100 opacity-100")}>
    <style>{`@keyframes nexQuizIn{from{opacity:0;transform:translateY(9px) scale(.995)}to{opacity:1;transform:translateY(0) scale(1)}}.nex-quiz-screen{animation:nexQuizIn .26s cubic-bezier(.2,.75,.25,1) both}`}</style>
    <div className="pointer-events-none fixed inset-0 overflow-hidden"><div className="absolute -left-32 -top-24 h-80 w-80 rounded-full bg-violet-600/15 blur-[100px]"/><div className="absolute -bottom-32 right-[-10%] h-96 w-96 rounded-full bg-cyan-500/10 blur-[110px]"/></div>
    <header className="relative z-10 flex shrink-0 items-center justify-between border-b border-white/[0.06] px-4 pb-3 pt-[max(12px,env(safe-area-inset-top))]"><button onClick={()=>setShowExit(true)} className="rounded-xl border border-white/10 bg-white/5 p-2 text-white/60"><ArrowLeft size={18}/></button><div className="flex items-center gap-2 text-xs font-black tracking-[.25em] text-white/75"><span className="grid h-7 w-7 place-items-center rounded-lg bg-gradient-to-br from-violet-500 to-cyan-400"><Zap size={15}/></span>NEX QUIZ</div><div className="flex items-center gap-1 rounded-full bg-orange-300/10 px-3 py-2 text-xs font-bold text-orange-200"><Flame size={14}/>{data.streak}</div></header>
    <main className="relative z-10 min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-5 sm:px-7"><div key={tab === 'lesson' ? tab + '-' + qIndex : tab} className="mx-auto max-w-3xl nex-quiz-screen">{tab==='home'&&renderHome()}{tab==='levels'&&renderLevels()}{tab==='leaderboard'&&renderLeaderboard()}{tab==='profile'&&renderProfile()}{tab==='premium'&&renderPremium()}{tab==='words'&&renderWords()}{tab==='assistant'&&renderAssistant()}{tab==='lesson'&&renderLesson()}</div></main>
    {tab!=='lesson'&&tab!=='assistant'&&tab!=='words'&&<nav className="relative z-10 grid shrink-0 grid-cols-5 border-t border-white/[0.08] bg-[#0b0c19]/95 px-2 pb-[max(8px,env(safe-area-inset-bottom))] pt-2 backdrop-blur-xl">{nav.map(n=>{const Icon=n.icon;const active=tab===n.id;return <button key={n.id} onClick={()=>setTab(n.id)} className={`flex flex-col items-center gap-1 rounded-xl py-2 text-[10px] font-semibold transition ${active?'text-violet-200':'text-white/35 hover:text-white/65'}`}><span className={`grid h-8 w-12 place-items-center rounded-xl ${active?'bg-violet-400/15':''}`}><Icon size={19}/></span>{n.label}{n.id==='leaderboard'&&<span className="sr-only">Middle tab</span>}</button>;})}</nav>}
    {showTeacherInbox&&<div className="fixed inset-0 z-[125] grid place-items-center bg-black/75 p-4 backdrop-blur-sm"><div className="w-full max-w-md max-h-[78vh] overflow-y-auto rounded-[26px] border border-white/10 bg-[#17182a] p-5 shadow-2xl"><div className="flex items-center justify-between"><div><div className="text-[10px] font-bold uppercase tracking-[.2em] text-amber-200">Teacher inbox</div><h3 className="mt-1 text-xl font-black">Messages</h3></div><button onClick={()=>setShowTeacherInbox(false)} className="rounded-xl bg-white/10 p-2"><X size={17}/></button></div><div className="mt-4 space-y-3">{teacherMessages.length===0?<p className="text-sm text-white/45">Пока сообщений нет.</p>:teacherMessages.map((m:any)=><button key={m.id} onClick={()=>markTeacherMessageRead(m.id)} className="w-full rounded-2xl border border-white/10 bg-white/[0.05] p-4 text-left"><div className="flex items-center justify-between gap-2"><strong className="text-sm">{m.title}</strong>{!m.is_read&&<span className="rounded-full bg-cyan-300/15 px-2 py-1 text-[9px] font-bold text-cyan-100">NEW</span>}</div><p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-white/70">{m.body}</p><p className="mt-2 text-[10px] text-white/35">{new Date(m.created_at+'Z').toLocaleString()}</p></button>)}</div></div></div>}
    {showExit&&<div className="fixed inset-0 z-[120] grid place-items-center bg-black/70 p-5"><div className="w-full max-w-sm rounded-2xl border border-white/10 bg-[#17182a] p-5"><h3 className="text-lg font-black">Выйти из Quiz?</h3><p className="mt-2 text-sm text-white/50">Прогресс и ответы сохраняются в твоём аккаунте.</p><div className="mt-5 flex gap-2"><button onClick={()=>setShowExit(false)} className="flex-1 rounded-xl bg-white/10 py-3 text-sm font-bold">Остаться</button><button onClick={exitQuiz} className="flex-1 rounded-xl bg-violet-500 py-3 text-sm font-bold">Выйти</button></div></div></div>}
  </div>;
}
