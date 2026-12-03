import React, { useEffect, useMemo, useState } from 'react';
import { Award, RotateCcw, ShieldCheck, Target, X } from 'lucide-react';
import {
  NEX_BOOST_FLAGS, claimBoostFreeze, getDueBoostWords, readBoostState,
  recordBoostReview, writeBoostState, type BoostWord, type BoostState,
} from '../lib/learningBoost';

type Props = {
  streak: number;
  achievements: string[];
  words: BoostWord[];
  onReviewed: (word: string, knewIt: boolean) => void;
};

const achievementLabels: Record<string, string> = {
  first: 'Первый урок', perfect: 'Без ошибок', five: '5 тем пройдено',
};

export function LearningBoostPanel({ streak, achievements, words, onReviewed }: Props) {
  const [boost, setBoost] = useState<BoostState>(() => readBoostState());
  const [reviewOpen, setReviewOpen] = useState(false);
  const [reviewQueue, setReviewQueue] = useState<BoostWord[]>([]);
  const [reviewedCount, setReviewedCount] = useState(0);
  const [answerVisible, setAnswerVisible] = useState(false);
  const dueWords = useMemo(() => getDueBoostWords(words), [words, boost]);
  const currentWord = reviewQueue[0];

  useEffect(() => {
    const refresh = () => setBoost(readBoostState());
    window.addEventListener('focus', refresh);
    window.addEventListener('nex-boost-change', refresh);
    return () => { window.removeEventListener('focus', refresh); window.removeEventListener('nex-boost-change', refresh); };
  }, []);

  const setGoal = (goal: number) => {
    const next = { ...readBoostState(), dailyGoal: goal };
    writeBoostState(next);
    setBoost(next);
  };

  const claimFreeze = () => setBoost(claimBoostFreeze(streak));

  const finishReview = (knewIt: boolean) => {
    if (!currentWord) return;
    const next = recordBoostReview(currentWord.word, knewIt);
    setBoost(next);
    onReviewed(currentWord.word, knewIt);
    const remaining = reviewQueue.slice(1);
    setReviewQueue(remaining);
    setReviewedCount((count) => count + 1);
    setAnswerVisible(false);
    if (!remaining.length) setReviewOpen(false);
  };

  return <section className="space-y-3 rounded-[24px] border border-cyan-300/15 bg-gradient-to-br from-[#102b3b] via-[#171c38] to-[#202044] p-4 shadow-[0_12px_36px_rgba(34,211,238,.07)]">
    {NEX_BOOST_FLAGS.dailyGoals && <div>
      <div className="flex items-center gap-2"><Target size={17} className="text-cyan-200"/><h3 className="text-sm font-black">Цель на сегодня</h3><span className="ml-auto text-[10px] text-white/40">{boost.completedToday}/{boost.dailyGoal} уроков</span></div>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-black/25"><div className="h-full rounded-full bg-gradient-to-r from-cyan-300 to-violet-400 transition-all" style={{ width: Math.min(100, boost.completedToday / Math.max(1, boost.dailyGoal) * 100) + '%' }}/></div>
      <div className="mt-3 flex items-center gap-2">{[1, 2, 3].map((goal) => <button key={goal} onClick={() => setGoal(goal)} className={'flex-1 rounded-xl border px-2 py-2 text-[11px] font-bold ' + (boost.dailyGoal === goal ? 'border-cyan-200/40 bg-cyan-200/15 text-cyan-100' : 'border-white/10 bg-white/[0.04] text-white/45')}>{goal} {goal === 1 ? 'урок' : 'урока'}</button>)}</div>
      {boost.completedToday >= boost.dailyGoal && <p className="mt-2 text-[11px] font-semibold text-emerald-200">Цель выполнена — отличный темп!</p>}
    </div>}
    <div className="grid grid-cols-2 gap-2">
      {NEX_BOOST_FLAGS.streakFreeze && <div className="rounded-2xl border border-orange-200/15 bg-orange-300/[0.07] p-3">
        <div className="flex items-center gap-2 text-orange-100"><ShieldCheck size={16}/><span className="text-xs font-bold">Streak Freeze</span></div>
        <div className="mt-2 text-xl font-black">{boost.freezeCount}</div>
        <p className="mt-1 text-[10px] leading-relaxed text-white/45">Защита серии от пропуска дня.</p>
        {streak >= 7 && boost.freezeCount === 0 && <button onClick={claimFreeze} className="mt-2 w-full rounded-lg bg-orange-200/15 py-2 text-[10px] font-bold text-orange-100">Получить за 7 дней</button>}
      </div>}
      {NEX_BOOST_FLAGS.spacedRepetition && <button onClick={() => { setReviewQueue(dueWords); setReviewedCount(0); setAnswerVisible(false); setReviewOpen(true); }} disabled={!dueWords.length} className="rounded-2xl border border-violet-200/15 bg-violet-300/[0.07] p-3 text-left disabled:opacity-50">
        <div className="flex items-center gap-2 text-violet-100"><RotateCcw size={16}/><span className="text-xs font-bold">Повторение</span></div>
        <div className="mt-2 text-xl font-black">{dueWords.length}</div>
        <p className="mt-1 text-[10px] leading-relaxed text-white/45">{dueWords.length ? 'Слова уже пора повторить.' : 'Пока всё повторено.'}</p>
      </button>}
    </div>
    {NEX_BOOST_FLAGS.achievements && <div className="border-t border-white/10 pt-3">
      <div className="mb-2 flex items-center gap-2 text-xs font-bold"><Award size={15} className="text-amber-200"/> Достижения</div>
      <div className="flex flex-wrap gap-2">{(achievements || []).length ? achievements.map((item) => <span key={item} className="rounded-full border border-amber-200/15 bg-amber-200/[0.07] px-3 py-1.5 text-[10px] font-semibold text-amber-100">{achievementLabels[item] || item}</span>) : <span className="text-[10px] text-white/40">Пройди первый урок, чтобы открыть награды.</span>}</div>
    </div>}
    {reviewOpen && currentWord && <div className="fixed inset-0 z-[130] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-sm rounded-[28px] border border-cyan-200/20 bg-[#142333] p-5 shadow-2xl">
        <div className="flex items-center justify-between"><div className="text-[10px] font-bold uppercase tracking-[.2em] text-cyan-200">Повторение слов · {reviewedCount + 1}/{reviewedCount + reviewQueue.length}</div><button onClick={() => setReviewOpen(false)} className="rounded-lg bg-white/5 p-2"><X size={16}/></button></div>
        <div className="py-10 text-center"><div className="text-3xl font-black">{currentWord.word}</div>{answerVisible ? <><div className="mt-3 text-sm text-cyan-100/80">{currentWord.translation}</div>{currentWord.example && <p className="mt-3 text-xs italic text-white/45">{currentWord.example}</p>}</> : <p className="mt-3 text-xs text-white/45">Вспомни перевод, затем открой ответ.</p>}</div>
        {answerVisible ? <div className="grid grid-cols-2 gap-2"><button onClick={() => finishReview(false)} className="rounded-xl border border-rose-200/20 bg-rose-300/10 py-3 text-xs font-bold text-rose-100">Ещё раз</button><button onClick={() => finishReview(true)} className="rounded-xl bg-emerald-400/15 py-3 text-xs font-bold text-emerald-100">Знаю</button></div> : <button onClick={() => setAnswerVisible(true)} className="w-full rounded-xl bg-cyan-300/15 py-3 text-xs font-bold text-cyan-100">Показать перевод</button>}
      </div>
    </div>}
  </section>;
}
