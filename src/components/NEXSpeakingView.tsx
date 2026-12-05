import React, { useEffect, useRef, useState } from 'react';
import { Activity, AlertCircle, ArrowRight, AudioLines, CheckCircle2, ChevronRight, Gauge, Languages, Mic, RefreshCw, Sparkles, Square, Volume2 } from 'lucide-react';
import { apiFetch } from '../lib/api';

type LearningLanguage = 'en' | 'ja' | 'ko';
type SpeakingIssue = { category: string; heard: string; better: string; reason: string };
type SpeakingAnalysis = {
  overall: string; detectedLanguage: string; languageMatch: boolean; transcript: string;
  scores: { pronunciation: number; fluency: number; grammar: number; vocabulary: number; clarity: number };
  strengths: string[]; issues: SpeakingIssue[]; improvedAnswer: string; estimatedLevel: string;
  nextPractice: string; audioConfidence: 'high' | 'medium' | 'low';
};
const QUESTION_BANK: Record<LearningLanguage, { prompt: string; translation: string; tip: string }[]> = {
  en: [
    { prompt: 'Tell me about a place you enjoy visiting. What makes it special to you?', translation: 'Расскажи о месте, которое тебе нравится посещать. Почему оно особенное?', tip: 'Try to give a reason and one real example.' },
    { prompt: 'Describe a skill you would like to learn. Why is it useful?', translation: 'Опиши навык, которому ты хотел бы научиться. Чем он полезен?', tip: 'Use “because”, “for example” and future forms.' },
    { prompt: 'Do you prefer studying alone or with other people? Explain your choice.', translation: 'Ты предпочитаешь учиться один или с другими? Объясни свой выбор.', tip: 'Compare both options before giving your opinion.' },
    { prompt: 'Talk about a memorable day and explain why you remember it.', translation: 'Расскажи о запомнившемся дне и объясни, почему помнишь его.', tip: 'Try past tenses and time expressions.' }
  ],
  ja: [
    { prompt: '好きな場所について話してください。そこが好きな理由と、そこで何をするかを教えてください。', translation: 'Расскажи о любимом месте: почему оно тебе нравится и что ты там делаешь.', tip: 'ゆっくり、はっきり話しましょう。 Говори спокойно и чётко.' },
    { prompt: 'これから勉強したいことは何ですか。それはなぜですか。', translation: 'Чему ты хотел бы научиться в будущем и почему?', tip: '理由を一つ、例を一つ話してみましょう。 Добавь причину и пример.' },
    { prompt: 'あなたの一日の生活について説明してください。', translation: 'Расскажи о своём обычном дне.', tip: 'Вспомни связки: まず、それから、最後に.' },
    { prompt: '友達と一緒にするのが好きなことは何ですか。', translation: 'Что тебе нравится делать вместе с друзьями?', tip: 'Попробуй использовать естественные частицы и связки.' }
  ],
  ko: [
    { prompt: '좋아하는 장소에 대해 이야기해 주세요. 그곳을 좋아하는 이유와 그곳에서 하는 일을 설명해 주세요.', translation: 'Расскажи о любимом месте, почему оно тебе нравится и что ты там делаешь.', tip: '천천히 또박또박 말해 보세요. Говори спокойно и отчётливо.' },
    { prompt: '앞으로 배우고 싶은 기술은 무엇이고, 왜 배우고 싶어요?', translation: 'Какому навыку ты хочешь научиться и почему?', tip: '이유와 예를 하나씩 말해 보세요. Добавь причину и пример.' },
    { prompt: '평소 하루 일과를 설명해 주세요.', translation: 'Опиши свой обычный день.', tip: 'Используй связки 그리고, 그래서, 하지만.' },
    { prompt: '친구와 함께하는 활동 중에서 가장 좋아하는 것은 무엇이에요?', translation: 'Какое занятие с друзьями тебе нравится больше всего?', tip: 'Попробуй объяснить свой выбор двумя предложениями.' }
  ]
};
const LANGUAGE_META = {
  en: { name: 'English', glyph: 'Aa', exam: 'IELTS · GENERAL SPEAKING', accent: 'blue' },
  ja: { name: '日本語', glyph: 'あ', exam: 'JLPT · SPEAKING PRACTICE', accent: 'pink' },
  ko: { name: '한국어', glyph: '한', exam: 'TOPIK · SPEAKING PRACTICE', accent: 'teal' }
};
const scoreItems = [
  ['pronunciation', 'Произношение'], ['fluency', 'Беглость речи'], ['grammar', 'Грамматика'],
  ['vocabulary', 'Словарный запас'], ['clarity', 'Понятность']
] as const;
const readBlob = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onerror = () => reject(new Error('Не удалось прочитать аудиозапись.'));
  reader.onload = () => {
    const value = String(reader.result || '');
    resolve(value.includes(',') ? value.slice(value.indexOf(',') + 1) : value);
  };
  reader.readAsDataURL(blob);
});
export function NEXSpeakingView({ language, level, onClose }: { language: LearningLanguage; level: string; onClose: () => void }) {
  const meta = LANGUAGE_META[language];
  const [questionIndex, setQuestionIndex] = useState(() => Math.floor(Math.random() * QUESTION_BANK[language].length));
  const [recording, setRecording] = useState(false);
  const [analysing, setAnalysing] = useState(false);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [analysis, setAnalysis] = useState<SpeakingAnalysis | null>(null);
  const [error, setError] = useState('');
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const stopTimerRef = useRef<number | null>(null);
  const question = QUESTION_BANK[language][questionIndex];
  const usefulPhrases = language === 'en' ? [['because', 'объясни причину'], ['for example', 'добавь пример'], ['I’m planning to…', 'планы на будущее'], ['I will be able to…', 'возможность в будущем'], ['It would help me…', 'объясни пользу']] : language === 'ja' ? [['なぜなら', 'потому что'], ['例えば', 'например'], ['将来は…したいです', 'в будущем я хочу…'], ['役に立ちます', 'это полезно']] : [['왜냐하면', 'потому что'], ['예를 들어', 'например'], ['앞으로 …할 거예요', 'в будущем я…'], ['도움이 돼요', 'это помогает']];
  const releaseStream = () => {
    if (streamRef.current) streamRef.current.getTracks().forEach(track => track.stop());
    streamRef.current = null;
  };
  const stopRecording = () => {
    if (stopTimerRef.current !== null) window.clearTimeout(stopTimerRef.current);
    stopTimerRef.current = null;
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== 'inactive') recorder.stop();
  };
  useEffect(() => () => {
    if (stopTimerRef.current !== null) window.clearTimeout(stopTimerRef.current);
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== 'inactive') recorder.stop();
    releaseStream();
  }, []);
  useEffect(() => {
    if (!recording) return;
    const timer = window.setInterval(() => setSeconds(value => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, [recording]);
  const startRecording = async () => {
    setError(''); setAnalysis(null); setAudioBlob(null); setSeconds(0);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('Запись голоса не поддерживается этим браузером. Открой NEX в Safari или Chrome с доступом к микрофону.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      streamRef.current = stream;
      const preferred = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg;codecs=opus'];
      const mimeType = preferred.find(type => MediaRecorder.isTypeSupported(type)) || '';
      const options: MediaRecorderOptions = { audioBitsPerSecond: 32000 };
      if (mimeType) options.mimeType = mimeType;
      let recorder: MediaRecorder;
      try { recorder = new MediaRecorder(stream, options); } catch { recorder = new MediaRecorder(stream); }
      chunksRef.current = [];
      recorder.ondataavailable = event => { if (event.data && event.data.size > 0) chunksRef.current.push(event.data); };
      recorder.onerror = () => { setError('Во время записи возникла ошибка. Попробуй ещё раз.'); setRecording(false); releaseStream(); };
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || mimeType || 'audio/webm' });
        setAudioBlob(blob.size > 1200 ? blob : null);
        if (blob.size <= 1200) setError('Запись получилась слишком короткой. Запиши ответ ещё раз.');
        setRecording(false); releaseStream();
      };
      recorderRef.current = recorder;
      recorder.start(250); setRecording(true);
      stopTimerRef.current = window.setTimeout(() => stopRecording(), 45000);
    } catch (err: any) {
      releaseStream();
      const message = String(err?.name || '');
      setError(message === 'NotAllowedError' || message === 'PermissionDeniedError'
        ? 'Разреши NEX доступ к микрофону в настройках браузера.'
        : 'Не удалось включить микрофон. Проверь разрешение и попробуй ещё раз.');
    }
  };
  const analyseRecording = async () => {
    if (!audioBlob || analysing) return;
    setAnalysing(true); setError('');
    try {
      const audioBase64 = await readBlob(audioBlob);
      if (audioBase64.length > 1700000) throw new Error('Запись слишком большая. Попробуй ответить короче — до 30–40 секунд.');
      const response = await apiFetch('/api/quiz/speaking', {
        method: 'POST',
        body: JSON.stringify({ language, level, question: question.prompt, mimeType: audioBlob.type || 'audio/webm', audioBase64, durationSeconds: seconds })
      });
      setAnalysis(response.analysis as SpeakingAnalysis);
    } catch (err: any) {
      setError(err?.message || 'Не удалось проанализировать ответ. Попробуй ещё раз.');
    } finally { setAnalysing(false); }
  };
  const nextQuestion = () => {
    setQuestionIndex(current => (current + 1) % QUESTION_BANK[language].length);
    setAnalysis(null); setAudioBlob(null); setError(''); setSeconds(0);
  };
  const scores = analysis ? Object.values(analysis.scores || {}).filter(value => typeof value === 'number') : [];
  const average = scores.length ? Math.round(scores.reduce((sum, value) => sum + value, 0) / scores.length) : 0;
  const renderTranscript = () => {
    const source = analysis?.transcript || '';
    if (!source) return null;
    const lower = source.toLocaleLowerCase();
    const nodes: React.ReactNode[] = [];
    let cursor = 0;
    (analysis?.issues || []).forEach((issue, issueIndex) => {
      const target = String(issue.heard || '').trim();
      if (!target) return;
      const found = lower.indexOf(target.toLocaleLowerCase(), cursor);
      if (found < 0) return;
      if (found > cursor) nodes.push(source.slice(cursor, found));
      nodes.push(<mark className="nex-speaking-error-mark" key={issueIndex}>{source.slice(found, found + target.length)}</mark>);
      cursor = found + target.length;
    });
    if (cursor < source.length) nodes.push(source.slice(cursor));
    return nodes.length ? nodes : source;
  };
  return <section className={'nex-speaking-view tone-' + meta.accent}>');
    let fragments: React.ReactNode[] = [source];
    (analysis?.issues || []).forEach((issue, issueIndex) => {
      const target = String(issue.heard || '').trim();
      if (!target) return;
      const pattern = new RegExp('(' + escapePattern(target) + ')', 'gi');
      const next: React.ReactNode[] = [];
      fragments.forEach(fragment => {
        if (typeof fragment !== 'string') { next.push(fragment); return; }
        fragment.split(pattern).forEach(part => next.push(part.toLocaleLowerCase() === target.toLocaleLowerCase() ? <mark className="nex-speaking-error-mark" key={issueIndex + '-' + next.length}>{part}</mark> : part));
      });
      fragments = next;
    });
    return fragments;
  };
  return <section className={'nex-speaking-view tone-' + meta.accent}>
    <div className="nex-speaking-heading"><div className="nex-speaking-eyebrow"><span className="nex-speaking-live-dot"/>{meta.exam}</div><div className="nex-speaking-title-row"><div><h1>Speaking practice</h1><p>Тренировка речи · {meta.name}</p></div><div className="nex-speaking-language-glyph">{meta.glyph}</div></div></div>
    <div className="nex-speaking-session-strip"><span><Gauge size={15}/> {level}</span><span><Languages size={15}/> {meta.name}</span><span><Activity size={15}/> 20–45 сек.</span></div>
    <article className="nex-speaking-question-card">
      <div className="nex-speaking-card-top"><span>QUESTION {String(questionIndex + 1).padStart(2, '0')}</span><span>PART 1 · SPEAKING</span></div>
      <h2 lang={language}>{question.prompt}</h2><p className="nex-speaking-translation">{question.translation}</p>
      <div className="nex-speaking-tip"><Sparkles size={15}/><span>{question.tip}</span></div>
      <button type="button" className="nex-speaking-next-question" onClick={nextQuestion} disabled={recording || analysing}><RefreshCw size={13}/> Другой вопрос</button>
    </article>
    {!analysis && <section className="nex-speaking-useful"><div className="nex-speaking-useful-head"><span>USEFUL PHRASES</span><small>Подсказки для ответа</small></div><div className="nex-speaking-useful-list">{usefulPhrases.map(([phrase, meaning]) => <div className="nex-speaking-phrase" key={phrase}><strong>{phrase}</strong><span>{meaning}</span></div>)}</div></section>}
    {!analysis && <div className="nex-speaking-recorder">
      <div className="nex-speaking-recorder-copy"><span>{recording ? 'ИДЁТ ЗАПИСЬ' : audioBlob ? 'ОТВЕТ ЗАПИСАН' : 'ТВОЙ ОТВЕТ'}</span><strong>{recording ? 'Говори спокойно и естественно' : audioBlob ? 'Ответ записан' : 'Нажми на микрофон и ответь'}</strong><small>{recording ? 'Нажми квадрат, чтобы закончить запись' : audioBlob ? 'Можно переходить к проверке ответа' : 'Лучше ответить полными предложениями'}</small></div>
      <div className={'nex-speaking-mic-wrap' + (recording ? ' is-recording' : '')}><span className="nex-speaking-mic-ring ring-one"/><span className="nex-speaking-mic-ring ring-two"/>
        <button type="button" className="nex-speaking-mic-button" onClick={recording ? stopRecording : audioBlob ? analyseRecording : startRecording} disabled={analysing} aria-label={recording ? 'Остановить запись' : audioBlob ? 'Проанализировать ответ' : 'Начать запись'}>
          {recording ? <Square size={26} fill="currentColor"/> : audioBlob ? analysing ? <AudioLines size={29}/> : <Sparkles size={28}/> : <Mic size={31}/>}
        </button>
      </div>
      <div className="nex-speaking-recorder-status">{recording ? <><span className="nex-speaking-recording-dot"/> Запись · {String(Math.floor(seconds / 60)).padStart(2, '0')}:{String(seconds % 60).padStart(2, '0')}</> : audioBlob ? <><CheckCircle2 size={14}/> Запись сохранена</> : 'МИКРОФОН'}</div>
      {audioBlob && !analysing && <button type="button" className="nex-speaking-analyse-button" onClick={analyseRecording}><Sparkles size={17}/> Проверить мой ответ <ArrowRight size={17}/></button>}
      {analysing && <div className="nex-speaking-thinking" role="status" aria-live="polite"><span/><span/><span/>Идёт анализ…</div>}
    </div>}
    {analysis && <div className="nex-speaking-results">
      <div className="nex-speaking-result-hero"><div className="nex-speaking-result-kicker"><CheckCircle2 size={15}/> SPEAKING REPORT</div><div className="nex-speaking-result-score"><strong>{average}</strong><span>/ 100</span></div><p>{analysis.overall}</p><div className={'nex-speaking-language-check' + (analysis.languageMatch ? ' is-match' : ' is-mismatch')}><Languages size={16}/><span>{analysis.languageMatch ? 'Ты ответил на изучаемом языке' : 'Ответ распознан — ниже показано, как сказать это на изучаемом языке'}</span><small>{analysis.detectedLanguage || 'Язык не определён'}</small></div><div className="nex-speaking-confidence">Точность распознавания: <strong>{analysis.audioConfidence==='high'?'высокая':analysis.audioConfidence==='low'?'низкая':'средняя'}</strong></div></div>
      <div className="nex-speaking-score-grid">{scoreItems.map(([key,label]) => <div className="nex-speaking-score-item" key={key}><div><span>{label}</span><strong>{analysis.scores?.[key] ?? '—'}</strong></div><div className="nex-speaking-score-track"><i style={{ width: Math.max(0, Math.min(100, Number(analysis.scores?.[key] ?? 0))) + '%' }}/></div></div>)}</div>
      {analysis.transcript && <section className="nex-speaking-feedback-card"><h3><Volume2 size={16}/> Твоя речь</h3><p>{renderTranscript()}</p></section>}
      {!!analysis.strengths?.length && <details className="nex-speaking-feedback-card nex-speaking-collapsible"><summary><CheckCircle2 size={16}/> Что получилось хорошо</summary><ul className="nex-speaking-strengths">{analysis.strengths.map((item,index)=><li key={index}>{item}</li>)}</ul></details>}
      {!!analysis.issues?.length && <details className="nex-speaking-feedback-card nex-speaking-collapsible"><summary><AlertCircle size={16}/> Ошибки и исправления</summary><div className="nex-speaking-issues">{analysis.issues.map((issue,index)=><article key={index}><span>{issue.category}</span><p className="nex-speaking-heard">Ты сказал: <strong>{issue.heard}</strong></p><p className="nex-speaking-better">Лучше: <strong>{issue.better}</strong></p><small>{issue.reason}</small></article>)}</div></details>}
      {analysis.improvedAnswer && <section className="nex-speaking-feedback-card"><h3><Sparkles size={16}/> Улучшенный вариант</h3><p lang={language}>{analysis.improvedAnswer}</p></section>}
      <details className="nex-speaking-feedback-card nex-speaking-next-step nex-speaking-collapsible"><summary><ArrowRight size={16}/> Следующая тренировка</summary><p>{analysis.nextPractice}</p><div className="nex-speaking-estimate">Ориентир по уровню: <strong>{analysis.estimatedLevel || 'Пока недостаточно данных'}</strong></div></details>
      <div className="nex-speaking-result-actions"><button type="button" onClick={nextQuestion}><RefreshCw size={16}/> Следующий вопрос</button><button type="button" onClick={onClose}>Вернуться в Quiz <ChevronRight size={16}/></button></div>
      <p className="nex-speaking-disclaimer">Ориентировочная оценка для практики. Акцент сам по себе не является ошибкой.</p>
    </div>}
    {error && <div role="alert" className="nex-speaking-error"><AlertCircle size={16}/>{error}</div>}
  </section>;
}
