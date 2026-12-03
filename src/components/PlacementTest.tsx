import React, { useMemo, useState } from 'react';
import { ArrowLeft, CheckCircle2, ChevronRight, GraduationCap, RotateCcw, Sparkles } from 'lucide-react';

type PlacementBand = 'A1' | 'A2' | 'B1' | 'B2' | 'C1';
type PlacementQuestion = { band: PlacementBand; prompt: string; options: string[]; answer: number; explanation: string };

const QUESTIONS = ([
  { band: 'A1', prompt: 'My sister ___ a student.', options: ['am', 'is', 'are', 'be'], answer: 1, explanation: 'С he / she / it используется is.' },
  { band: 'A1', prompt: 'We ___ from Uzbekistan.', options: ['is', 'am', 'are', 'be'], answer: 2, explanation: 'С we используется are.' },
  { band: 'A1', prompt: 'Choose the correct sentence.', options: ['He like tea.', 'He likes tea.', 'He liking tea.', 'He does likes tea.'], answer: 1, explanation: 'В Present Simple после he / she / it добавляется -s.' },
  { band: 'A1', prompt: 'What time is “half past seven”?', options: ['7:15', '7:30', '7:45', '8:30'], answer: 1, explanation: 'Half past seven — 7:30.' },
  { band: 'A1', prompt: 'There ___ two books on the table.', options: ['is', 'are', 'am', 'be'], answer: 1, explanation: 'There are используется с существительным во множественном числе.' },

  { band: 'A2', prompt: 'Yesterday, I ___ my grandparents.', options: ['visit', 'visited', 'have visit', 'visiting'], answer: 1, explanation: 'Для завершённого действия в прошлом используем Past Simple.' },
  { band: 'A2', prompt: 'I have lived here ___ three years.', options: ['since', 'during', 'for', 'from'], answer: 2, explanation: 'For указывает на продолжительность периода.' },
  { band: 'A2', prompt: 'If it rains, we ___ at home.', options: ['stay', 'stayed', 'will stay', 'would stayed'], answer: 2, explanation: 'First Conditional: If + Present Simple, will + verb.' },
  { band: 'A2', prompt: 'This exercise is ___ than the last one.', options: ['easy', 'easier', 'easiest', 'more easy'], answer: 1, explanation: 'Короткие прилагательные обычно образуют сравнительную степень с -er.' },
  { band: 'A2', prompt: 'Could you tell me where ___?', options: ['is the station', 'the station is', 'does the station', 'station it is'], answer: 1, explanation: 'В косвенном вопросе используется прямой порядок слов.' },

  { band: 'B1', prompt: 'By the time we arrived, the film ___.', options: ['starts', 'has started', 'had started', 'was start'], answer: 2, explanation: 'Past Perfect показывает действие, завершившееся до другого момента в прошлом.' },
  { band: 'B1', prompt: 'I’m not used to ___ up so early.', options: ['get', 'got', 'getting', 'have got'], answer: 2, explanation: 'После be used to используется существительное или герундий.' },
  { band: 'B1', prompt: 'The meeting was ___ because the manager was ill.', options: ['put off', 'taken after', 'made up', 'looked into'], answer: 0, explanation: 'Put off означает отложить.' },
  { band: 'B1', prompt: 'She asked me ___ I had finished the report.', options: ['that', 'whether', 'what', 'which'], answer: 1, explanation: 'Whether вводит косвенный вопрос с выбором да / нет.' },
  { band: 'B1', prompt: 'Choose the best connector: “The plan was expensive. ___, it was successful.”', options: ['Although', 'Despite', 'Nevertheless', 'Because'], answer: 2, explanation: 'Nevertheless связывает две противопоставленные мысли.' },

  { band: 'B2', prompt: 'If I had known about the delay, I ___ earlier.', options: ['would leave', 'would have left', 'will leave', 'had left'], answer: 1, explanation: 'Third Conditional: If + Past Perfect, would have + past participle.' },
  { band: 'B2', prompt: 'The proposal, ___ was submitted yesterday, is being reviewed.', options: ['who', 'whose', 'which', 'where'], answer: 2, explanation: 'Which относится к неодушевлённому предмету в относительном предложении.' },
  { band: 'B2', prompt: 'The new policy is expected to ___ a significant impact.', options: ['do', 'make', 'have', 'get'], answer: 2, explanation: 'Устойчивая комбинация — have an impact.' },
  { band: 'B2', prompt: 'Rarely ___ such a convincing argument.', options: ['I have heard', 'have I heard', 'I heard have', 'heard I have'], answer: 1, explanation: 'После Rarely в начале предложения используется инверсия.' },
  { band: 'B2', prompt: 'Choose the closest meaning of “to mitigate a problem”.', options: ['To make it less severe', 'To ignore it completely', 'To cause it deliberately', 'To describe it briefly'], answer: 0, explanation: 'Mitigate означает смягчать или уменьшать серьёзность проблемы.' },

  { band: 'C1', prompt: 'The findings are compelling, ___ not entirely conclusive.', options: ['albeit', 'whereas', 'thereby', 'unless'], answer: 0, explanation: 'Albeit означает «хотя» и вводит уступку.' },
  { band: 'C1', prompt: 'Her explanation was so ___ that even specialists struggled to follow it.', options: ['lucid', 'opaque', 'mundane', 'tentative'], answer: 1, explanation: 'Opaque в переносном смысле означает трудный для понимания.' },
  { band: 'C1', prompt: 'No sooner ___ the announcement than questions began.', options: ['they made', 'had they made', 'they had made', 'did they made'], answer: 1, explanation: 'No sooner в начале предложения требует инверсии; типичная конструкция — No sooner had … than.' },
  { band: 'C1', prompt: 'The evidence is too scant to ___ a definitive conclusion.', options: ['draw', 'raise', 'put', 'reach up'], answer: 0, explanation: 'Draw a conclusion — прийти к выводу.' },
  { band: 'C1', prompt: 'Which phrase best means “to deliberately avoid discussing a difficult subject”?', options: ['to address the issue', 'to skirt around the issue', 'to shed light on the issue', 'to get to grips with the issue'], answer: 1, explanation: 'To skirt around an issue — намеренно обходить неудобную тему.' },
] as PlacementQuestion[]).filter((_, index) => [0, 1, 5, 6, 10, 11, 15, 16, 20, 21].includes(index));

const BANDS: PlacementBand[] = ['A1', 'A2', 'B1', 'B2', 'C1'];
const STORAGE_KEY = 'nex-placement-result-v1';

export function PlacementTest({ onClose, onStartLevel }: { onClose: () => void; onStartLevel: (level: PlacementBand) => void }) {
  const [started, setStarted] = useState(false);
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<number[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [result, setResult] = useState<{ level: PlacementBand; score: number; total: number; bands: Record<PlacementBand, number> } | null>(() => {
    try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null'); } catch { return null; }
  });
  const current = QUESTIONS[index];
  const progress = useMemo(() => Math.round(((answers.length + (selected !== null ? 1 : 0)) / QUESTIONS.length) * 100), [answers.length, selected]);

  const finish = (finalAnswers: number[]) => {
    const bands = BANDS.reduce((acc, band) => {
      acc[band] = QUESTIONS.reduce((sum, question, questionIndex) => sum + (question.band === band && finalAnswers[questionIndex] === question.answer ? 1 : 0), 0);
      return acc;
    }, {} as Record<PlacementBand, number>);
    let level: PlacementBand = 'A1';
    for (const band of BANDS) {
      if (bands[band] >= 2) level = band;
      else break;
    }
    const next = { level, score: finalAnswers.reduce((sum, answer, i) => sum + (answer === QUESTIONS[i].answer ? 1 : 0), 0), total: QUESTIONS.length, bands };
    setResult(next);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  };

  const choose = (option: number) => {
    if (selected !== null) return;
    setSelected(option);
  };
  const next = () => {
    if (selected === null) return;
    const updated = [...answers, selected];
    setAnswers(updated);
    setSelected(null);
    if (index === QUESTIONS.length - 1) finish(updated);
    else setIndex(index + 1);
  };
  const restart = () => { localStorage.removeItem(STORAGE_KEY); setStarted(true); setIndex(0); setAnswers([]); setSelected(null); setResult(null); };

  return <div className="nex-placement-overlay fixed inset-0 z-[140] overflow-y-auto bg-[#0b1220] text-white">
    <div className="mx-auto min-h-full w-full max-w-2xl px-4 pb-10 pt-[max(18px,env(safe-area-inset-top))]">
      <header className="flex items-center justify-between gap-3">
        <button onClick={onClose} className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.05] px-3 py-2 text-xs font-semibold text-white/65"><ArrowLeft size={15}/> Назад</button>
        <div className="flex items-center gap-2 text-xs font-black tracking-[.18em] text-cyan-100"><GraduationCap size={18}/> NEX PLACEMENT</div>
        <span className="text-[10px] text-white/35">A1 — C1</span>
      </header>

      {!started && !result && <section className="mt-8 rounded-[28px] border border-cyan-200/15 bg-gradient-to-br from-[#1d3654] via-[#1a2444] to-[#252044] p-6">
        <div className="grid h-14 w-14 place-items-center rounded-2xl bg-cyan-200/10 text-cyan-100"><Sparkles size={26}/></div>
        <p className="mt-5 text-[10px] font-black tracking-[.22em] text-cyan-200">ПРОВЕРЬ СВОЙ АНГЛИЙСКИЙ</p>
        <h1 className="mt-2 text-3xl font-black leading-tight">Найди свой уровень</h1>
        <p className="mt-3 text-sm leading-relaxed text-white/60">10 вопросов от A1 до C1. Короткий тест проверит грамматику, лексику и понимание английских конструкций, а затем предложит подходящий стартовый уровень.</p>
        <div className="mt-5 grid grid-cols-3 gap-2">{[{value:'10',label:'вопросов'},{value:'5',label:'уровней'},{value:'5–7',label:'минут'}].map(item=><div key={item.label} className="rounded-2xl border border-white/10 bg-white/[0.06] p-3"><div className="text-lg font-black">{item.value}</div><div className="text-[10px] text-white/45">{item.label}</div></div>)}</div>
        <button onClick={()=>setStarted(true)} className="mt-6 flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-cyan-500 to-violet-500 py-4 text-sm font-black shadow-lg shadow-cyan-950/30">Начать тест <ChevronRight size={17}/></button>
      </section>}

      {started && !result && <section className="mt-7">
        <div className="flex items-end justify-between gap-3"><div><div className="text-[10px] font-black tracking-[.2em] text-cyan-200">ВОПРОС {index + 1} ИЗ {QUESTIONS.length}</div><h1 className="mt-1 text-2xl font-black">{current.band} · Placement test</h1></div><div className="text-sm font-bold text-cyan-100">{progress}%</div></div>
        <div className="mt-4 h-2 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-violet-400 transition-all" style={{ width: progress + '%' }}/></div>
        <div className="mt-6 rounded-[26px] border border-white/10 bg-white/[0.045] p-5 sm:p-7">
          <p className="text-[10px] font-bold tracking-[.18em] text-white/40">ВЫБЕРИ ОДИН ПРАВИЛЬНЫЙ ОТВЕТ</p>
          <h2 className="mt-4 text-xl font-bold leading-relaxed sm:text-2xl">{current.prompt}</h2>
          <div className="mt-6 space-y-2">{current.options.map((option, optionIndex)=><button key={option} onClick={()=>choose(optionIndex)} className={'flex w-full items-center gap-3 rounded-2xl border p-4 text-left text-sm font-semibold transition ' + (selected===optionIndex ? 'border-cyan-200/50 bg-cyan-300/10 text-cyan-50' : 'border-white/10 bg-black/10 text-white/75 hover:bg-white/[0.07]')}><span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-white/10 text-[11px]">{String.fromCharCode(65+optionIndex)}</span>{option}</button>)}</div>
          {selected!==null&&<div className="mt-4 rounded-xl border border-cyan-200/10 bg-cyan-200/[0.06] p-3 text-xs leading-relaxed text-cyan-50/75">{current.explanation}</div>}
          <button disabled={selected===null} onClick={next} className="mt-5 flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-cyan-500 to-violet-500 py-3.5 text-sm font-black disabled:opacity-35">{index===QUESTIONS.length-1?'Завершить тест':'Следующий вопрос'} <ChevronRight size={16}/></button>
        </div>
        <p className="mt-4 text-center text-[10px] text-white/30">Ответы не влияют на XP и обычный прогресс уроков.</p>
      </section>}

      {result && <section className="mt-7">
        <div className="rounded-[28px] border border-emerald-200/15 bg-gradient-to-br from-[#173e42] via-[#172d3d] to-[#202044] p-6">
          <div className="flex items-center gap-2 text-[10px] font-black tracking-[.2em] text-emerald-200"><CheckCircle2 size={16}/> ТЕСТ ЗАВЕРШЁН</div>
          <p className="mt-5 text-sm text-white/55">Предварительная оценка твоего уровня</p>
          <div className="mt-1 text-5xl font-black text-emerald-100">{result.level}</div>
          <div className="mt-2 text-sm text-white/65">{result.score} из {result.total} правильных ответов</div>
          <div className="mt-5 grid grid-cols-5 gap-2">{BANDS.map(band=><div key={band} className="rounded-xl border border-white/10 bg-white/[0.06] p-2 text-center"><div className="text-xs font-black">{band}</div><div className="mt-1 text-sm font-bold text-cyan-100">{result.bands[band]}/2</div></div>)}</div>
          <p className="mt-4 text-xs leading-relaxed text-white/55">Оценка основана на коротком тесте грамматики и лексики, поэтому это ориентир, а не официальный CEFR-сертификат. Для точной оценки также нужны Listening, Speaking и Writing.</p>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2"><button onClick={()=>onStartLevel(result.level)} className="flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-violet-500 to-cyan-500 py-4 text-sm font-black">Начать с {result.level} <ChevronRight size={16}/></button><button onClick={restart} className="flex items-center justify-center gap-2 rounded-2xl border border-white/10 bg-white/[0.05] py-4 text-sm font-bold text-white/70"><RotateCcw size={15}/> Пройти заново</button></div>
      </section>}

      <p className="mt-8 text-center text-[10px] text-white/25">NEX · English level check</p>
    </div>
  </div>;
}
