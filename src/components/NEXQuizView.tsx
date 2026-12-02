import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft, ArrowRight, BookOpen, Brain, Check, ChevronRight, Crown, Flame,
  GraduationCap, Heart, Languages, Lock, Medal, PawPrint, RotateCcw, Share2,
  Sparkles, Star, Swords, Trophy, Volume2, X, Zap
} from 'lucide-react';

type QuizCategory = 'Vocabulary' | 'Spelling' | 'Grammar' | 'Reading' | 'IELTS' | 'CEFR' | 'School English';
type Question = { prompt: string; options: string[]; answer: number; note: string; level: string };

const questionSets: Record<QuizCategory, Question[]> = {
  Vocabulary: [
    { prompt: 'What does “reliable” mean?', options: ['Надёжный', 'Редкий', 'Шумный', 'Уставший'], answer: 0, note: 'Reliable = надёжный, тот, на кого можно положиться.', level: 'A2' },
    { prompt: 'Choose the meaning of “eventually”.', options: ['Случайно', 'В конце концов', 'Немедленно', 'Возможно'], answer: 1, note: 'Eventually означает «в конце концов / со временем».', level: 'B1' },
    { prompt: 'What is a synonym of “rapid”?', options: ['Slow', 'Careful', 'Fast', 'Quiet'], answer: 2, note: 'Rapid и fast означают «быстрый».', level: 'B1' },
    { prompt: '“Affordable” means…', options: ['Дорогой', 'Доступный по цене', 'Необходимый', 'Современный'], answer: 1, note: 'Affordable — доступный по цене.', level: 'B1' },
    { prompt: 'Choose the closest meaning of “significant”.', options: ['Important', 'Tiny', 'Ordinary', 'Unclear'], answer: 0, note: 'Significant = важный, значительный.', level: 'B2' },
  ],
  Spelling: [
    { prompt: 'Choose the correct spelling.', options: ['Beautifull', 'Beautiful', 'Beutiful', 'Beautyfull'], answer: 1, note: 'Правильно: beautiful.', level: 'A2' },
    { prompt: 'Choose the correct spelling.', options: ['Necessary', 'Neccessary', 'Necesary', 'Neccesary'], answer: 0, note: 'Necessary пишется с одной c и двумя s.', level: 'B1' },
    { prompt: 'Choose the correct spelling.', options: ['Environment', 'Enviroment', 'Envirenment', 'Enviornment'], answer: 0, note: 'Правильно: environment.', level: 'B1' },
    { prompt: 'Choose the correct spelling.', options: ['Occured', 'Occurred', 'Ocurred', 'Occurrd'], answer: 1, note: 'Occurred — две c и две r.', level: 'B2' },
    { prompt: 'Choose the correct spelling.', options: ['Accommodation', 'Accomodation', 'Acommodation', 'Accommadation'], answer: 0, note: 'Accommodation — двойные c и m.', level: 'B2' },
  ],
  Grammar: [
    { prompt: 'She ___ to school every day.', options: ['go', 'goes', 'going', 'gone'], answer: 1, note: 'В Present Simple с he/she/it добавляем -s или -es.', level: 'A1' },
    { prompt: 'I have lived here ___ 2020.', options: ['for', 'at', 'since', 'from'], answer: 2, note: 'Since используется с точкой начала периода.', level: 'A2' },
    { prompt: 'If I ___ more time, I would travel.', options: ['have', 'had', 'will have', 'has'], answer: 1, note: 'Second Conditional: If + Past Simple, would + verb.', level: 'B1' },
    { prompt: 'The report ___ yesterday.', options: ['finished', 'was finished', 'has finish', 'is finishing'], answer: 1, note: 'Пассивный залог в Past Simple: was/were + V3.', level: 'B1' },
    { prompt: 'Hardly ___ arrived when it started raining.', options: ['I had', 'had I', 'I have', 'have I'], answer: 1, note: 'После Hardly в начале предложения используется инверсия.', level: 'C1' },
  ],
  Reading: [
    { prompt: 'Mia takes the bus because it is cheaper than driving. Why does she take the bus?', options: ['It is faster', 'It costs less', 'She dislikes cars', 'It is more comfortable'], answer: 1, note: 'В тексте прямо сказано: cheaper — дешевле.', level: 'A2' },
    { prompt: 'A city introduced more bicycle lanes. After a year, cycling increased and traffic noise decreased. What is the main idea?', options: ['Cars were banned', 'Bike lanes may improve city life', 'Cycling became expensive', 'Noise increased'], answer: 1, note: 'Главная мысль — велодорожки могут улучшать городскую среду.', level: 'B1' },
    { prompt: 'The author says the results are “promising but preliminary”. This means…', options: ['Final and certain', 'Encouraging but not conclusive', 'Completely negative', 'Impossible to measure'], answer: 1, note: 'Preliminary означает предварительный: выводы ещё нельзя считать окончательными.', level: 'B2' },
  ],
  IELTS: [
    { prompt: 'IELTS Reading: “The policy was implemented gradually.” What does implemented mean?', options: ['Cancelled', 'Put into effect', 'Criticised', 'Delayed'], answer: 1, note: 'Implemented = введён в действие / реализован.', level: 'B2' },
    { prompt: 'Choose the best academic connector: “___ the cost was high, the project continued.”', options: ['Despite', 'Although', 'Because', 'Therefore'], answer: 1, note: 'Although соединяет две части предложения с подлежащим и сказуемым.', level: 'B2' },
    { prompt: 'Which phrase is most suitable for IELTS Writing Task 2?', options: ['A lot of people think', 'It is widely argued that', 'Everyone knows', 'I wanna say'], answer: 1, note: 'It is widely argued that — более академичная формулировка.', level: 'B2' },
  ],
  CEFR: [
    { prompt: 'A1: Choose the correct sentence.', options: ['He are my friend.', 'He is my friend.', 'He be my friend.', 'He am my friend.'], answer: 1, note: 'С местоимением he используется форма is.', level: 'A1' },
    { prompt: 'B1: I’m looking forward ___ you.', options: ['see', 'to see', 'to seeing', 'seeing to'], answer: 2, note: 'Look forward to + существительное или герундий (-ing).', level: 'B1' },
    { prompt: 'B2: “Despite being tired, she continued.” Choose the closest meaning.', options: ['She stopped because she was tired', 'She continued although she was tired', 'She was not tired', 'She continued to become tired'], answer: 1, note: 'Despite being tired = несмотря на усталость.', level: 'B2' },
  ],
  'School English': [
    { prompt: 'Choose the plural of “child”.', options: ['Childs', 'Childes', 'Children', 'Childrens'], answer: 2, note: 'Child → children — неправильная форма множественного числа.', level: 'A2' },
    { prompt: 'What is the opposite of “generous”?', options: ['Kind', 'Selfish', 'Helpful', 'Polite'], answer: 1, note: 'Generous — щедрый; selfish — эгоистичный.', level: 'B1' },
    { prompt: 'Choose the correct question.', options: ['Where you live?', 'Where do you live?', 'Where does you live?', 'Where are you live?'], answer: 1, note: 'В Present Simple вопрос строится с do/does.', level: 'A1' },
  ],
};

const categories: { name: QuizCategory; sub: string; icon: React.ElementType; color: string }[] = [
  { name: 'Vocabulary', sub: 'Words & translation', icon: Languages, color: 'from-violet-500 to-indigo-500' },
  { name: 'Spelling', sub: 'Write it correctly', icon: BookOpen, color: 'from-sky-500 to-cyan-400' },
  { name: 'Grammar', sub: 'Build perfect sentences', icon: GraduationCap, color: 'from-emerald-500 to-teal-400' },
  { name: 'Reading', sub: 'Understand the text', icon: Brain, color: 'from-amber-500 to-orange-400' },
  { name: 'IELTS', sub: 'Exam-style practice', icon: Trophy, color: 'from-rose-500 to-pink-500' },
  { name: 'CEFR', sub: 'A1 to C2 practice', icon: Star, color: 'from-fuchsia-500 to-purple-500' },
  { name: 'School English', sub: 'School-level English', icon: GraduationCap, color: 'from-lime-500 to-green-500' },
];

const PETS = [
  { id: 'fox', name: 'Fox', emoji: '🦊', color: 'from-orange-400 to-rose-500', aura: 'rgba(251,146,60,.32)' },
  { id: 'dragon', name: 'Dragon', emoji: '🐉', color: 'from-violet-500 to-fuchsia-500', aura: 'rgba(168,85,247,.34)' },
  { id: 'cat', name: 'Cat', emoji: '🐱', color: 'from-sky-400 to-indigo-500', aura: 'rgba(56,189,248,.32)' },
  { id: 'axolotl', name: 'Axolotl', emoji: '🦎', color: 'from-pink-400 to-purple-500', aura: 'rgba(244,114,182,.32)' },
];

type SavedProgress = { pet?: { id: string; name: string }; xp: number; level: number; streak: number; completed: number; best: number; achievements: string[]; lastDay?: string };

const STORAGE_KEY = 'nex-quiz-progress-v1';

export function NEXQuizView({ onExit }: { onExit: () => void }) {
  const [progress, setProgress] = useState<SavedProgress>(() => {
    try { return { xp: 0, level: 1, streak: 0, completed: 0, best: 0, achievements: [], ...JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') }; }
    catch { return { xp: 0, level: 1, streak: 0, completed: 0, best: 0, achievements: [] }; }
  });
  const [screen, setScreen] = useState<'home' | 'create' | 'quiz' | 'result' | 'leaderboard'>('home');
  const [petChoice, setPetChoice] = useState(PETS[0].id);
  const [petName, setPetName] = useState('');
  const [category, setCategory] = useState<QuizCategory>('Vocabulary');
  const [questionIndex, setQuestionIndex] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  const [answers, setAnswers] = useState<boolean[]>([]);
  const [touchStart, setTouchStart] = useState<number | null>(null);
  const [battleCopied, setBattleCopied] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => { localStorage.setItem(STORAGE_KEY, JSON.stringify(progress)); }, [progress]);
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, []);

  const pet = PETS.find(p => p.id === progress.pet?.id) || PETS[0];
  const questions = questionSets[category];
  const question = questions[questionIndex];
  const score = answers.filter(Boolean).length;

  const award = (correct: number) => {
    const today = new Date().toISOString().slice(0, 10);
    setProgress(prev => {
      const achievements = new Set(prev.achievements);
      if (prev.completed + 1 >= 1) achievements.add('first-quiz');
      if (correct === questions.length) achievements.add('perfect');
      if (prev.xp + correct * 20 >= 100) achievements.add('century');
      const streak = prev.lastDay === today ? prev.streak : prev.lastDay === new Date(Date.now() - 86400000).toISOString().slice(0,10) ? prev.streak + 1 : 1;
      const xp = prev.xp + correct * 20 + 10;
      return { ...prev, xp, level: Math.floor(xp / 100) + 1, streak, completed: prev.completed + 1, best: Math.max(prev.best, correct), achievements: Array.from(achievements), lastDay: today };
    });
  };

  const startQuiz = (next: QuizCategory) => {
    setCategory(next); setQuestionIndex(0); setSelected(null); setAnswers([]); setScreen('quiz');
  };
  const chooseAnswer = (idx: number) => {
    if (selected !== null) return;
    setSelected(idx);
    const correct = idx === question.answer;
    const nextAnswers = [...answers, correct];
    setAnswers(nextAnswers);
    window.setTimeout(() => {
      if (questionIndex + 1 >= questions.length) {
        award(nextAnswers.filter(Boolean).length);
        setScreen('result');
      } else {
        setQuestionIndex(i => i + 1);
        setSelected(null);
      }
    }, 850);
  };

  const inviteBattle = async () => {
    const url = window.location.origin + '/?quiz-battle=' + Math.random().toString(36).slice(2, 8).toUpperCase();
    const text = 'Join my NEX Quiz Battle! ' + url;
    try {
      if (navigator.share) await navigator.share({ title: 'NEX Quiz Battle', text, url });
      else { await navigator.clipboard.writeText(text); setBattleCopied(true); window.setTimeout(() => setBattleCopied(false), 1800); }
    } catch { /* user cancelled sharing */ }
  };

  const beginTouch = (e: React.TouchEvent) => setTouchStart(e.changedTouches[0]?.clientX ?? null);
  const finishTouch = (e: React.TouchEvent) => {
    if (touchStart === null) return;
    const delta = e.changedTouches[0].clientX - touchStart;
    if (Math.abs(delta) > 115 && screen !== 'quiz') onExit();
    setTouchStart(null);
  };

  const progressPercent = (progress.xp % 100);
  const petStage = Math.min(3, Math.floor(progress.level / 5));
  const xpToNext = 100 - progressPercent;

  return (
    <div ref={scrollRef} onTouchStart={beginTouch} onTouchEnd={finishTouch} className="fixed inset-0 z-[100] overflow-y-auto overscroll-contain bg-[#080914] text-white selection:bg-violet-500/30">
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute -top-32 left-[-15%] h-80 w-80 rounded-full bg-violet-600/20 blur-[100px]" />
        <div className="absolute top-[35%] right-[-20%] h-96 w-96 rounded-full bg-cyan-500/10 blur-[110px]" />
        <div className="absolute bottom-[-20%] left-[15%] h-80 w-80 rounded-full bg-fuchsia-500/10 blur-[100px]" />
      </div>
      <div className="relative mx-auto min-h-full w-full max-w-6xl px-4 pb-12 pt-[max(18px,env(safe-area-inset-top))] sm:px-7">
        <header className="mb-7 flex items-center justify-between">
          <button onClick={onExit} className="flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.06] px-3.5 py-2 text-sm text-white/75 transition hover:bg-white/10"><ArrowLeft size={16}/> Exit</button>
          <div className="flex items-center gap-2 text-xs font-black tracking-[.28em] text-white/70"><span className="grid h-8 w-8 place-items-center rounded-xl bg-gradient-to-br from-violet-500 to-cyan-400 text-white shadow-lg shadow-violet-500/20"><Zap size={17}/></span>NEX QUIZ</div>
          <button onClick={() => setScreen('leaderboard')} className="flex items-center gap-2 rounded-full border border-amber-300/20 bg-amber-300/10 px-3.5 py-2 text-sm font-semibold text-amber-200"><Trophy size={15}/> Rank</button>
        </header>

        {screen === 'create' && (
          <section className="mx-auto max-w-3xl animate-in fade-in duration-300">
            <button onClick={() => setScreen('home')} className="mb-5 flex items-center gap-2 text-sm text-white/50"><ArrowLeft size={16}/> Back</button>
            <div className="rounded-[2rem] border border-white/10 bg-white/[0.045] p-5 shadow-2xl shadow-black/20 sm:p-8">
              <div className="text-center">
                <div className="mb-2 text-xs font-bold uppercase tracking-[.25em] text-violet-300">Your learning companion</div>
                <h1 className="text-3xl font-black tracking-tight sm:text-4xl">Create your pet</h1>
                <p className="mt-2 text-sm text-white/50">Choose a companion. It grows as you learn.</p>
                <div className="relative mx-auto mt-7 grid h-48 w-48 place-items-center">
                  <div className="absolute inset-4 rounded-full blur-2xl" style={{ background: PETS.find(p=>p.id===petChoice)?.aura }} />
                  <div className={`relative grid h-40 w-40 place-items-center rounded-[2.8rem] border border-white/20 bg-gradient-to-br ${PETS.find(p=>p.id===petChoice)?.color} shadow-[0_25px_70px_rgba(0,0,0,.45)]`}>
                    <div className="absolute inset-2 rounded-[2.3rem] border border-white/25" />
                    <span className="drop-shadow-[0_12px_12px_rgba(0,0,0,.25)]" style={{fontSize:92}}>{PETS.find(p=>p.id===petChoice)?.emoji}</span>
                    <span className="absolute bottom-3 right-4 h-4 w-4 rounded-full border-2 border-white/70 bg-emerald-300 shadow-lg" />
                  </div>
                </div>
              </div>
              <div className="mt-7 grid grid-cols-4 gap-2">
                {PETS.map(p => <button key={p.id} onClick={() => setPetChoice(p.id)} className={`rounded-2xl border p-3 text-center transition ${petChoice===p.id?'border-violet-400 bg-violet-500/15':'border-white/10 bg-white/[0.03]'}`}><div className="text-3xl">{p.emoji}</div><div className="mt-1 text-xs font-semibold text-white/75">{p.name}</div></button>)}
              </div>
              <label className="mt-6 block text-xs font-bold uppercase tracking-widest text-white/40">Pet name</label>
              <input value={petName} onChange={e=>setPetName(e.target.value)} maxLength={16} placeholder="Give your pet a name..." className="mt-2 w-full rounded-2xl border border-white/10 bg-black/30 px-4 py-4 text-base outline-none placeholder:text-white/25 focus:border-violet-400/70"/>
              <button disabled={!petName.trim()} onClick={() => { setProgress(p=>({...p,pet:{id:petChoice,name:petName.trim()}})); setScreen('home'); }} className="mt-5 flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-violet-600 to-indigo-500 py-4 font-bold shadow-lg shadow-violet-900/30 transition disabled:cursor-not-allowed disabled:opacity-35">Create my pet <Sparkles size={17}/></button>
            </div>
          </section>
        )}

        {screen === 'home' && (
          <div className="animate-in fade-in duration-300">
            <section className="relative overflow-hidden rounded-[2rem] border border-white/10 bg-gradient-to-br from-[#17172d] via-[#111529] to-[#102331] p-5 sm:p-7">
              <div className="absolute -right-12 -top-20 h-64 w-64 rounded-full bg-violet-500/15 blur-3xl"/>
              <div className="relative flex flex-col items-center gap-5 sm:flex-row sm:items-center">
                <div className="relative grid h-36 w-36 shrink-0 place-items-center">
                  <div className="absolute inset-1 rounded-full blur-2xl" style={{background:pet.aura}}/>
                  <div className={`relative grid h-32 w-32 place-items-center rounded-[2.3rem] border border-white/20 bg-gradient-to-br ${pet.color} shadow-2xl`}><span className="text-[76px] drop-shadow-xl">{progress.pet ? pet.emoji : '🥚'}</span></div>
                  <span className="absolute -bottom-1 rounded-full border border-white/10 bg-[#111827] px-3 py-1 text-[10px] font-bold uppercase tracking-widest text-white/70">Lv. {progress.level}</span>
                </div>
                <div className="min-w-0 flex-1 text-center sm:text-left">
                  <div className="text-xs font-bold uppercase tracking-[.25em] text-cyan-300">Your learning partner</div>
                  <h1 className="mt-1 text-3xl font-black tracking-tight sm:text-4xl">{progress.pet ? progress.pet.name : 'Meet your pet'}</h1>
                  <p className="mt-1 text-sm text-white/50">{progress.pet ? 'Your pet is ready for a new challenge.' : 'Create your 3D-style companion and start learning.'}</p>
                  <div className="mt-5 flex flex-wrap justify-center gap-2 sm:justify-start">
                    <span className="rounded-full border border-amber-300/20 bg-amber-300/10 px-3 py-1.5 text-xs font-bold text-amber-200"><Zap size={13} className="mr-1 inline"/> {progress.xp} XP</span>
                    <span className="rounded-full border border-orange-300/20 bg-orange-300/10 px-3 py-1.5 text-xs font-bold text-orange-200"><Flame size={13} className="mr-1 inline"/> {progress.streak} day streak</span>
                    <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-bold text-white/65"><Trophy size={13} className="mr-1 inline"/> {progress.completed} quizzes</span>
                  </div>
                  <div className="mt-4">
                    <div className="mb-1.5 flex justify-between text-[11px] font-semibold text-white/45"><span>Level {progress.level}</span><span>{progressPercent}/100 XP to next level</span></div>
                    <div className="h-2 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-gradient-to-r from-violet-400 to-cyan-300 transition-all" style={{width:progressPercent+'%'}}/></div>
                  </div>
                </div>
              </div>
              {!progress.pet && <button onClick={()=>setScreen('create')} className="relative mt-6 flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-violet-600 to-indigo-500 py-3.5 font-bold shadow-lg shadow-violet-900/30">Create your pet <PawPrint size={17}/></button>}
            </section>

            <div className="mt-7 flex items-end justify-between gap-3"><div><div className="text-xs font-bold uppercase tracking-[.25em] text-violet-300">Choose your path</div><h2 className="mt-1 text-2xl font-black">English practice</h2><p className="mt-1 text-sm text-white/45">Short challenges. Real progress.</p></div><span className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs text-white/50">7 categories</span></div>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {categories.map((item, index) => { const Icon=item.icon; return <button key={item.name} onClick={()=>{ if (!progress.pet) { setCategory(item.name); setScreen('create'); } else startQuiz(item.name); }} className="group flex items-center gap-4 rounded-2xl border border-white/10 bg-white/[0.045] p-4 text-left transition hover:-translate-y-0.5 hover:border-white/20 hover:bg-white/[0.075]"><div className={`grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-gradient-to-br ${item.color} shadow-lg`}><Icon size={22}/></div><div className="min-w-0 flex-1"><div className="font-bold">{item.name}</div><div className="mt-0.5 text-xs text-white/45">{item.sub}</div></div><ChevronRight className="text-white/25 transition group-hover:translate-x-1 group-hover:text-white/70" size={18}/></button>; })}
            </div>

            <div className="mt-7 grid gap-3 sm:grid-cols-2">
              <button onClick={()=>setScreen('leaderboard')} className="flex items-center gap-4 rounded-2xl border border-amber-300/15 bg-amber-300/[0.06] p-4 text-left"><div className="grid h-11 w-11 place-items-center rounded-xl bg-amber-300/15 text-amber-200"><Crown size={22}/></div><div className="flex-1"><div className="font-bold">Leaderboard</div><div className="text-xs text-white/45">See your progress and rank</div></div><ChevronRight size={18} className="text-white/35"/></button>
              <button onClick={inviteBattle} className="flex items-center gap-4 rounded-2xl border border-violet-300/15 bg-violet-300/[0.06] p-4 text-left"><div className="grid h-11 w-11 place-items-center rounded-xl bg-violet-300/15 text-violet-200"><Swords size={22}/></div><div className="flex-1"><div className="font-bold">Challenge a friend</div><div className="text-xs text-white/45">{battleCopied?'Invite copied!':'Share a Quiz Battle invite'}</div></div><Share2 size={18} className="text-white/35"/></button>
            </div>

            <section className="mt-7 rounded-2xl border border-white/10 bg-white/[0.035] p-5">
              <div className="flex items-center gap-2 font-bold"><Medal size={18} className="text-amber-300"/> Achievements</div>
              <div className="mt-4 grid grid-cols-3 gap-2 sm:grid-cols-4">
                {[{id:'first-quiz',name:'First steps',emoji:'🎯'},{id:'perfect',name:'Perfect round',emoji:'💎'},{id:'century',name:'100 XP',emoji:'⚡'}].map(a=><div key={a.id} className={`rounded-xl border p-3 text-center ${progress.achievements.includes(a.id)?'border-amber-300/20 bg-amber-300/10':'border-white/5 bg-black/10 opacity-40'}`}><div className="text-2xl">{a.emoji}</div><div className="mt-1 text-[10px] font-bold text-white/70">{a.name}</div>{!progress.achievements.includes(a.id)&&<Lock size={11} className="mx-auto mt-1 text-white/30"/>}</div>)}
              </div>
            </section>
          </div>
        )}

        {screen === 'quiz' && question && (
          <section className="mx-auto max-w-2xl animate-in fade-in duration-200">
            <div className="mb-6 flex items-center justify-between"><button onClick={()=>setScreen('home')} className="flex items-center gap-2 text-sm text-white/50"><X size={17}/> Quit quiz</button><span className="rounded-full border border-violet-300/20 bg-violet-300/10 px-3 py-1.5 text-xs font-bold text-violet-200">{category}</span></div>
            <div className="mb-8"><div className="mb-2 flex justify-between text-xs text-white/45"><span>Question {questionIndex+1} of {questions.length}</span><span>{question.level} level</span></div><div className="h-2 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-gradient-to-r from-violet-500 to-cyan-300 transition-all duration-300" style={{width:((questionIndex+1)/questions.length*100)+'%'}}/></div></div>
            <div className="rounded-[2rem] border border-white/10 bg-white/[0.045] p-5 sm:p-8">
              <div className="mb-3 text-xs font-bold uppercase tracking-[.25em] text-cyan-300">Choose the correct answer</div>
              <h2 className="text-2xl font-black leading-snug sm:text-3xl">{question.prompt}</h2>
              <div className="mt-7 grid gap-3">{question.options.map((option,idx)=>{const isSelected=selected===idx; const isCorrect=idx===question.answer; let cls='border-white/10 bg-white/[0.035] hover:bg-white/[0.08]'; if(selected!==null&&isCorrect)cls='border-emerald-400/50 bg-emerald-400/10'; else if(isSelected)cls='border-rose-400/50 bg-rose-400/10'; return <button key={option} disabled={selected!==null} onClick={()=>chooseAnswer(idx)} className={`flex min-h-14 items-center gap-3 rounded-2xl border px-4 py-3 text-left transition ${cls}`}><span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-white/5 text-xs font-bold text-white/55">{String.fromCharCode(65+idx)}</span><span className="flex-1 font-semibold">{option}</span>{selected!==null&&isCorrect&&<Check size={18} className="text-emerald-300"/>}{isSelected&&!isCorrect&&<X size={18} className="text-rose-300"/>}</button>;})}</div>
              {selected!==null&&<div className={`mt-5 rounded-2xl border p-4 text-sm ${selected===question.answer?'border-emerald-400/20 bg-emerald-400/10 text-emerald-100':'border-rose-400/20 bg-rose-400/10 text-rose-100'}`}><div className="mb-1 font-bold">{selected===question.answer?'Correct! +20 XP':'Not quite — keep going!'}</div><div className="text-white/65">{question.note}</div></div>}
            </div>
          </section>
        )}

        {screen === 'result' && (
          <section className="mx-auto max-w-xl animate-in fade-in duration-300">
            <div className="rounded-[2rem] border border-white/10 bg-white/[0.045] p-7 text-center sm:p-10">
              <div className="mx-auto grid h-24 w-24 place-items-center rounded-[2rem] bg-gradient-to-br from-amber-300/20 to-violet-400/20 text-5xl">🏆</div>
              <div className="mt-5 text-xs font-bold uppercase tracking-[.25em] text-amber-200">Challenge complete</div>
              <h1 className="mt-2 text-3xl font-black">Great work!</h1>
              <div className="mt-7 text-6xl font-black tabular-nums">{score}<span className="text-2xl text-white/30">/{questions.length}</span></div>
              <p className="mt-2 text-sm text-white/50">Correct answers</p>
              <div className="mt-6 flex justify-center gap-3"><span className="rounded-full border border-amber-300/20 bg-amber-300/10 px-4 py-2 text-sm font-bold text-amber-200">+{score*20+10} XP</span><span className="rounded-full border border-violet-300/20 bg-violet-300/10 px-4 py-2 text-sm font-bold text-violet-200">Level {progress.level}</span></div>
              <div className="mt-8 grid grid-cols-2 gap-3"><button onClick={()=>startQuiz(category)} className="flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-violet-600 to-indigo-500 py-3.5 font-bold"><RotateCcw size={16}/> Try again</button><button onClick={()=>setScreen('home')} className="flex items-center justify-center gap-2 rounded-2xl border border-white/10 bg-white/5 py-3.5 font-bold">Continue <ArrowRight size={16}/></button></div>
            </div>
          </section>
        )}

        {screen === 'leaderboard' && (
          <section className="mx-auto max-w-2xl animate-in fade-in duration-300">
            <button onClick={()=>setScreen('home')} className="mb-5 flex items-center gap-2 text-sm text-white/50"><ArrowLeft size={16}/> Back to Quiz</button>
            <div className="rounded-[2rem] border border-white/10 bg-white/[0.045] p-5 sm:p-8">
              <div className="text-center"><div className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-amber-300/10 text-amber-200"><Trophy size={30}/></div><h1 className="mt-4 text-3xl font-black">Leaderboard</h1><p className="mt-1 text-sm text-white/45">Your personal learning stats</p></div>
              <div className="mt-7 flex items-center gap-4 rounded-2xl border border-violet-300/20 bg-violet-300/10 p-4"><div className="grid h-10 w-10 place-items-center rounded-xl bg-violet-400/20 text-violet-200"><Medal size={20}/></div><div className="flex-1"><div className="font-bold">You</div><div className="text-xs text-white/45">Level {progress.level} · {progress.completed} quizzes</div></div><div className="font-black text-amber-200">{progress.xp} XP</div></div>
              <p className="mt-5 text-center text-xs leading-relaxed text-white/35">Friends leaderboard and live Quiz Battles will activate when multiplayer sync is connected.</p>
              <button onClick={inviteBattle} className="mt-5 flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-violet-600 to-indigo-500 py-3.5 font-bold"><Share2 size={17}/> Invite a friend to compete</button>
            </div>
          </section>
        )}
        <footer className="mt-10 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-[10px] font-semibold uppercase tracking-[.2em] text-white/25"><span>Learn</span><span>·</span><span>Level up</span><span>·</span><span>Grow together</span></footer>
      </div>
    </div>
  );
}
