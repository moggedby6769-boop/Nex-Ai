import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { formatNexDateTime } from '../lib/dateFormat';
import { apiFetch } from '../lib/api';
import { PlacementTest } from './PlacementTest';
import { NEXSpeakingView } from './NEXSpeakingView';
import '../nex-speaking.css';
import { NEX_PLACEMENT_TEST_ENABLED } from '../lib/featureFlags';
import { NEX_BOOST_FLAGS, consumeBoostFreezeIfNeeded, recordBoostAnswer, recordBoostLesson } from '../lib/learningBoost';
import { nexAudio } from '../lib/audioSynth';
import { ArrowLeft, BookOpen, BookOpenText, Brain, Check, ChevronRight, Crown, Flame, GraduationCap, Headphones, Home, Languages, Link2, Lock, MessageSquare, PenLine, Sparkles, Star, Trophy, UserRound, X, Zap, Mic } from 'lucide-react';

type LearningLanguage='en'|'ja'|'ko';
type Level = { name: string; short: string; band: string; description: string; focus: string; categories: string[] };
type Question = { prompt: string; promptRu?: string; options: string[]; answer: number; note: string; word?: string; translation?: string };

const renderLanguageText = (value: string, language: LearningLanguage) => {
  const terms: Record<LearningLanguage, string[]> = {
    en: ['English', 'IELTS', 'Beginner', 'Elementary', 'Pre-Intermediate', 'Intermediate', 'XP', 'English'],
    ja: ['Japanese', 'JLPT', 'N5', 'N1', 'хирагана', 'катакана', 'кандзи', 'ромадзи', 'Kana', 'Kanji'],
    ko: ['Korean', 'TOPIK', 'хангыль', 'слогов', 'произношение', 'грамматика', '한국어']
  };
  const pattern = new RegExp('(' + terms[language].slice().sort((a,b)=>b.length-a.length).join('|') + ')', 'gi');
  return value.split(pattern).map((part,index) => terms[language].some(term=>term.toLowerCase()===part.toLowerCase())
    ? <strong className="nex-intro-highlight" key={index}>{part}</strong>
    : <React.Fragment key={index}>{part}</React.Fragment>);
};

const LEVELS: Level[] = [
  { name: 'Beginner', short: 'A0', band: 'Starter', description: 'Первые фразы и уверенная база.', focus: 'Простая грамматика, базовые слова и короткие тексты.', categories: ['Grammar', 'Vocabulary', 'Everyday phrases', 'Reading'] },
  { name: 'Elementary', short: 'A1', band: 'Basic', description: 'Общение в повседневных ситуациях.', focus: 'Вопросы, времена, полезные выражения и короткое письмо.', categories: ['Grammar', 'Vocabulary', 'Everyday phrases', 'Reading', 'Writing'] },
  { name: 'Pre-Intermediate', short: 'A2', band: 'Waystage', description: 'Разговоры о планах, опыте и привычных темах.', focus: 'Прошедшее и будущее время, фразовые глаголы и аудирование.', categories: ['Grammar', 'Vocabulary', 'Phrasal verbs', 'Reading', 'Listening', 'Writing'] },
  { name: 'Intermediate', short: 'B1', band: 'Independent', description: 'Свободнее выражай мысли и аргументируй мнение.', focus: 'Conditionals, collocations, связные тексты и аудирование.', categories: ['Grammar', 'Vocabulary', 'Collocations', 'Phrasal verbs', 'Reading', 'Listening', 'Writing'] },
  { name: 'Upper-Intermediate', short: 'B2', band: 'Vantage', description: 'Работай со сложными текстами и естественной речью.', focus: 'Точная лексика, сложная грамматика и академическое письмо.', categories: ['Advanced vocabulary', 'Grammar', 'Collocations', 'Phrasal verbs', 'Reading', 'Listening', 'Writing'] },
  { name: 'Pre-IELTS', short: 'B2+', band: 'Exam prep', description: 'Освой формат экзамена и стратегии подготовки.', focus: 'Типы заданий, paraphrasing, timing и анализ ответов.', categories: ['IELTS vocabulary', 'Reading skills', 'Listening skills', 'Writing Task 1', 'Writing Task 2'] },
  { name: 'IELTS', short: 'Exam', band: 'Band 4–9', description: 'Практикуй экзаменационные задания и навыки IELTS.', focus: 'Academic vocabulary и четыре экзаменационных навыка.', categories: ['Listening', 'Reading', 'Writing Task 1', 'Writing Task 2', 'Speaking'] },
];
const COURSE_LEVELS:Record<'ja'|'ko',Level[]>={ja:[
{name:'Japanese N5',short:'N5',band:'Beginner',description:'Начни с хираганы (ひらがな), каны и первых кандзи.',focus:'Чтение хираганы, базовые кандзи, слова, частицы и простые предложения.',categories:['Hiragana','Kanji','Vocabulary','Grammar','Everyday phrases']},
{name:'Japanese N4',short:'N4',band:'Elementary',description:'Строй простые фразы и понимай знакомые темы.',focus:'Частицы, формы глаголов и повседневная лексика.',categories:['Vocabulary','Grammar','Everyday phrases']},
{name:'Japanese N3',short:'N3',band:'Intermediate',description:'Понимай связную речь и тексты.',focus:'Грамматика среднего уровня и чтение.',categories:['Vocabulary','Grammar','Reading']},
{name:'Japanese N2',short:'N2',band:'Upper',description:'Работай со сложными текстами.',focus:'Продвинутая лексика и грамматика.',categories:['Vocabulary','Grammar','Reading']},
{name:'Japanese N1',short:'N1',band:'Advanced',description:'Развивай точность и понимание сложного японского.',focus:'Сложные конструкции и оттенки значений.',categories:['Vocabulary','Grammar','Reading']}],
ko:[
{name:'Korean TOPIK 1',short:'1급',band:'Beginner',description:'Освой хангыль и простые фразы.',focus:'Базовые слова и простые предложения.',categories:['Vocabulary','Grammar','Everyday phrases']},
{name:'Korean TOPIK 2',short:'2급',band:'Elementary',description:'Общайся в бытовых ситуациях.',focus:'Частицы, окончания и повседневная лексика.',categories:['Vocabulary','Grammar','Everyday phrases']},
{name:'Korean TOPIK 3',short:'3급',band:'Intermediate',description:'Понимай связные диалоги и тексты.',focus:'Грамматика среднего уровня и чтение.',categories:['Vocabulary','Grammar','Reading']},
{name:'Korean TOPIK 4',short:'4급',band:'Upper',description:'Используй корейский в учёбе и работе.',focus:'Сложные окончания и лексика.',categories:['Vocabulary','Grammar','Reading']},
{name:'Korean TOPIK 5–6',short:'5–6급',band:'Advanced',description:'Работай с продвинутыми текстами.',focus:'Продвинутая грамматика и чтение.',categories:['Vocabulary','Grammar','Reading']} ]};
const COURSE_QUESTIONS:Record<'ja'|'ko',Record<string,Question[]>>={
ja:{
Hiragana:[
{prompt:'Какая хирагана обозначает звук «а»?',options:['あ','い','う','え'],answer:0,note:'あ — первый знак хираганы.'},
{prompt:'Выбери знак «ki».',options:['さ','き','ち','に'],answer:1,note:'き читается как «ки».'},
{prompt:'Как читается знак 「ね」?',options:['na','ne','no','ni'],answer:1,note:'ね читается как «ne».'},
{prompt:'Найди знак 「す」.',options:['す','む','る','ろ'],answer:0,note:'す читается как «su».'},
{prompt:'Какой знак завершает ряд あ・い・う・え・…?',options:['お','か','き','く'],answer:0,note:'После え идёт お.'}],
Vocabulary:[
{prompt:'Что означает 「ねこ」?',options:['Собака','Кошка','Птица','Рыба'],answer:1,note:'ねこ (neko) — кошка.',word:'ねこ',translation:'кошка'},
{prompt:'Выбери перевод 「みず」.',options:['Вода','Огонь','Дом','Книга'],answer:0,note:'みず (mizu) — вода.',word:'みず',translation:'вода'},
{prompt:'Что означает 「がっこう」?',options:['Магазин','Школа','Станция','Парк'],answer:1,note:'がっこう — школа.',word:'がっこう',translation:'школа'}],
Grammar:[
{prompt:'Выбери частицу: わたし ___ がくせいです。',options:['は','を','に','で'],answer:0,note:'は обозначает тему предложения.'},
{prompt:'Как сказать «Это книга»?',options:['これは本です。','これを本ます。','ここ本でした。','これに本。'],answer:0,note:'これは本です — это книга.'},
{prompt:'Прошедшая форма: きのう学校へ ___。',options:['行きます','行きました','行くです','行って'],answer:1,note:'行きました — прошедшая форма.'}],
'Everyday phrases':[
{prompt:'Как сказать «Здравствуйте»?',options:['ありがとう','こんにちは','さようなら','すみません'],answer:1,note:'こんにちは — здравствуйте.',word:'こんにちは',translation:'здравствуйте'},
{prompt:'Что означает 「ありがとう」?',options:['Извините','Спасибо','До свидания','Доброе утро'],answer:1,note:'ありがとう — спасибо.',word:'ありがとう',translation:'спасибо'},
{prompt:'Как сказать «Извините»?',options:['すみません','おはよう','こんばんは','いただきます'],answer:0,note:'すみません — извините.'}],
Reading:[{prompt:'Прочитай: わたしは学生です。Кто говорит?',options:['Учитель','Ученик','Врач','Друг'],answer:1,note:'学生 — ученик / студент.'}],Kanji:[{prompt:'Что означает 「山」?',options:['Река','Гора','Дерево','Поле'],answer:1,note:'山 (やま) — гора.',word:'山',translation:'гора'},{prompt:'Как читается 「川」?',options:['かわ','やま','ひ','みず'],answer:0,note:'川 читается かわ (kawa).',word:'川',translation:'река'},{prompt:'Что означает 「日」?',options:['Луна','Огонь','Солнце / день','Человек'],answer:2,note:'日 означает солнце или день.',word:'日',translation:'солнце; день'},{prompt:'Выбери кандзи «человек».',options:['人','大','口','月'],answer:0,note:'人 (ひと) — человек.',word:'人',translation:'человек'},{prompt:'Что означает 「水」?',options:['Земля','Вода','Дерево','Небо'],answer:1,note:'水 (みず) — вода.',word:'水',translation:'вода'},{prompt:'Какой знак означает «дерево»?',options:['木','火','金','土'],answer:0,note:'木 (き) — дерево.',word:'木',translation:'дерево'}]},
ko:{
Vocabulary:[
{prompt:'Что означает 「물」?',options:['Вода','Еда','Дом','Книга'],answer:0,note:'물 — вода.',word:'물',translation:'вода'},
{prompt:'Перевод 「학교」?',options:['Магазин','Школа','Больница','Парк'],answer:1,note:'학교 — школа.',word:'학교',translation:'школа'},
{prompt:'Что означает 「친구」?',options:['Семья','Учитель','Друг','Студент'],answer:2,note:'친구 — друг.',word:'친구',translation:'друг'}],
Grammar:[
{prompt:'Выбери форму: 저는 학생___。',options:['입니다','을','에','가요'],answer:0,note:'저는 학생입니다 — я ученик.'},
{prompt:'Как сказать «Я ем»?',options:['저는 먹어요','저는 먹었어요','저는 먹을까요','저는 먹지 않아요'],answer:0,note:'먹어요 — ем.'},
{prompt:'Прошедшее время: 어제 학교에 ___。',options:['가요','갔어요','갈 거예요','가세요'],answer:1,note:'갔어요 — ходил / пошёл.'}],
'Everyday phrases':[
{prompt:'Как сказать «Здравствуйте»?',options:['감사합니다','안녕하세요','안녕히 가세요','죄송합니다'],answer:1,note:'안녕하세요 — здравствуйте.',word:'안녕하세요',translation:'здравствуйте'},
{prompt:'Что означает 「감사합니다」?',options:['Спасибо','Извините','Пока','Доброе утро'],answer:0,note:'감사합니다 — спасибо.',word:'감사합니다',translation:'спасибо'},
{prompt:'Как сказать «Извините»?',options:['괜찮아요','죄송합니다','반갑습니다','잘 자요'],answer:1,note:'죄송합니다 — извините.'}],
Reading:[{prompt:'Прочитай: 저는 학생입니다. Кто говорит?',options:['Учитель','Ученик / студент','Врач','Друг'],answer:1,note:'학생 — ученик / студент.'}] }};
const TOPIC_ICONS: Record<string, React.ComponentType<any>> = { Hiragana: Languages, Kanji: BookOpenText, Grammar: Brain, Vocabulary: BookOpen, 'Everyday phrases': MessageSquare, Reading: BookOpenText, Writing: PenLine, Listening: Headphones, 'Phrasal verbs': Zap, Collocations: Link2, 'Advanced vocabulary': Sparkles, 'IELTS vocabulary': GraduationCap, 'Reading skills': BookOpenText, 'Listening skills': Headphones, 'Writing Task 1': PenLine, 'Writing Task 2': PenLine, Speaking: MessageSquare };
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
const getQuizStorageKey = (userId: number) => `nex-quiz-progress-v2:${userId}`;
const getQuizLanguageKey = (userId: number) => `nex-quiz-language-v1:${userId}`;
const getQuizOnboardingKey = (userId: number) => `nex-quiz-onboarding-v2:${userId}`;
const empty: Saved = { xp: 0, completed: 0, streak: 0, activityDays: [], unlocked: 0, done: [], words: [], missed: [], achievements: [], correct: 0, total: 0 };
type Tab = 'home' | 'levels' | 'leaderboard' | 'profile' | 'words' | 'premium' | 'lesson' | 'homework' | 'speaking';
export function NEXQuizView({ onExit, userId }: { onExit: () => void; userId: number }) {
  const storageKey = getQuizStorageKey(userId);
  const languageKey = getQuizLanguageKey(userId);
  const onboardingKey = getQuizOnboardingKey(userId);
  const [learningLanguage,setLearningLanguage]=useState<LearningLanguage>(()=>{try{const v=localStorage.getItem(languageKey);return v==='ja'||v==='ko'?v:'en';}catch{return 'en';}});
  const [data, setData] = useState<Saved>(() => { try { return { ...empty, ...JSON.parse(localStorage.getItem(storageKey) || '{}') }; } catch { return empty; } });
  const [tab, setTab] = useState<Tab>('home');
  const [showPlacementTest, setShowPlacementTest] = useState(false);
  const [onboardingTransition, setOnboardingTransition] = useState<'idle' | 'out' | 'in'>('idle');
  const [onboardingHandoff, setOnboardingHandoff] = useState(false);
  const [handoffSlide, setHandoffSlide] = useState<any>(null);
  const [introStage, setIntroStage] = useState<'welcome'|'language'|'level'|'features'|null>(()=> {
    try {
      return localStorage.getItem(onboardingKey) === 'done' ? null : 'welcome';
    } catch { return 'welcome'; }
  });
  const [levelIndex, setLevelIndex] = useState(0);
  const [category, setCategory] = useState('First words');
  const [qIndex, setQIndex] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [touchStart, setTouchStart] = useState<{ x: number; y: number } | null>(null);
  
  const [syncReady, setSyncReady] = useState(false);
  const onboardingVersionKey = 'nex-quiz-onboarding-version-v1:' + userId;
  const [teacherMessages, setTeacherMessages] = useState<any[]>([]);
  const [showTeacherInbox, setShowTeacherInbox] = useState(false);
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
  const [exitDirection, setExitDirection] = useState<'left' | 'right' | 'down'>('down');
  const [premiumNotice, setPremiumNotice] = useState(false);
  const [isPremium, setIsPremium] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [showOwnLanguagePicker, setShowOwnLanguagePicker] = useState(false);
  const [ownLanguageSaving, setOwnLanguageSaving] = useState(false);
  const [ownLanguageError, setOwnLanguageError] = useState('');
  const [premiumPlans, setPremiumPlans] = useState<any[]>([]);
  const [premiumReason, setPremiumReason] = useState('');
  const [premiumBusy, setPremiumBusy] = useState(false);
  const [premiumOrderUrl, setPremiumOrderUrl] = useState('');
  const [premiumOrderMessage, setPremiumOrderMessage] = useState('');
  const [homeworkText, setHomeworkText] = useState('');
  const [homeworkBusy, setHomeworkBusy] = useState(false);
  const [homeworkResult, setHomeworkResult] = useState('');
  const [homeworkError, setHomeworkError] = useState('');
  const lessonStartedRef = useRef(false);
  const [lessonAnswers, setLessonAnswers] = useState<boolean[]>([]);
  const [lastResult, setLastResult] = useState<{ score: number; total: number; label: string } | null>(null);
  const courseLevels=learningLanguage==='en'?LEVELS:COURSE_LEVELS[learningLanguage];
  const activeLevel=courseLevels[Math.min(levelIndex,courseLevels.length-1)];
  const QUESTION_BANK_ALIASES: Record<string, string> = {
    Grammar: 'Basic grammar',
    Vocabulary: 'First words',
    Reading: 'Reading skills',
    Listening: 'Listening skills',
    Writing: 'Writing Task 1',
    'Phrasal verbs': 'Advanced vocabulary',
    Collocations: 'Advanced vocabulary',
  };
  const fallbackQuestions=learningLanguage==='en'?(QUESTIONS[category]||QUESTIONS[QUESTION_BANK_ALIASES[category]||'First words']||QUESTIONS['First words']):(COURSE_QUESTIONS[learningLanguage][category]||COURSE_QUESTIONS[learningLanguage].Vocabulary);
  const currentQuestions = customQuestions?.length ? customQuestions : fallbackQuestions;
  const question = currentQuestions[qIndex];
  const xpPercent = data.xp % 100;
  const band = data.completed < 3 ? 'Not assessed' : data.correct / Math.max(1, data.total) >= .85 ? '6.5–7.5 (rough)' : data.correct / Math.max(1, data.total) >= .65 ? '5.5–6.5 (rough)' : 'Below 5.5 (rough)';
  const trackEvent=(type:string,details:Record<string,unknown>={})=>{apiFetch('/api/quiz/events',{method:'POST',body:JSON.stringify({type,sessionId,level:activeLevel.name,topic:category,language:learningLanguage,...details})}).catch(()=>{});};
  useEffect(() => {
    apiFetch('/api/auth/me').then((r) => {
      setIsPremium(Boolean(r.user?.is_premium));
      setIsAdmin(['admin','super_admin','moderator'].includes(String(r.user?.role || '').toLowerCase()));
    }).catch(() => {});
  }, []);
  const changeOwnLearningLanguage = async (language: LearningLanguage) => {
    if (!isAdmin || ownLanguageSaving || language === learningLanguage) return;
    setOwnLanguageSaving(true);
    setOwnLanguageError('');
    try {
      await apiFetch('/api/admin/quiz/students/' + userId + '/language', { method: 'PATCH', body: JSON.stringify({ language }) });
      setLearningLanguage(language);
      try { localStorage.setItem(languageKey, language); localStorage.removeItem(onboardingKey); } catch {}
      setLevelIndex(0); setCategory(language === 'ja' ? 'Hiragana' : 'Vocabulary'); setQIndex(0); setPicked(null);
      setIntroStage('welcome');
      setShowOwnLanguagePicker(false);
    } catch (error: any) {
      setOwnLanguageError(error?.message || 'Не удалось изменить язык. Проверь подключение и попробуй ещё раз.');
    } finally {
      setOwnLanguageSaving(false);
    }
  };
  useEffect(() => {
    if (tab !== 'premium') return;
    apiFetch('/api/store').then((r) => setPremiumPlans(r.premiumPlans || [])).catch(() => setPremiumPlans([]));
  }, [tab]);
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
      const assignedLanguage: LearningLanguage = result.learningLanguage === 'ja' || result.learningLanguage === 'ko' ? result.learningLanguage : 'en';
      setLearningLanguage(assignedLanguage);
      try {
        const remoteVersion = String(result.onboardingVersion ?? 0);
        const localVersion = localStorage.getItem(onboardingVersionKey);
        if (localVersion === null) {
          localStorage.setItem(onboardingVersionKey, remoteVersion);
        } else if (localVersion !== remoteVersion) {
          localStorage.removeItem(onboardingKey);
          localStorage.setItem(onboardingVersionKey, remoteVersion);
          setIntroStage('welcome');
        }
        localStorage.setItem(languageKey, assignedLanguage);
      } catch {}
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
    localStorage.setItem(storageKey, JSON.stringify(data));
    if (!syncReady) return;
    apiFetch('/api/quiz/progress', {
      method: 'PUT',
      body: JSON.stringify({ ...data, activity: { screen: tab, language: learningLanguage, level: activeLevel.name, topic: category, status: tab === 'lesson' ? 'Completing a lesson' : 'Studying', question: tab === 'lesson' ? question?.prompt : '' , questionIndex: tab === 'lesson' ? qIndex + 1 : 0, lastDay: data.lastDay || null } }),
    }).catch(() => {});
  }, [data, syncReady, tab, levelIndex, category, qIndex]);
  useEffect(() => {
    const timer = window.setInterval(() => {
      apiFetch('/api/quiz/progress').then((result) => {
        setTeacherMessages(result.messages || []);
        const assignedLanguage: LearningLanguage = result.learningLanguage === 'ja' || result.learningLanguage === 'ko' ? result.learningLanguage : 'en';
        setLearningLanguage(assignedLanguage);
        try {
          const remoteVersion = String(result.onboardingVersion ?? 0);
          const localVersion = localStorage.getItem(onboardingVersionKey);
          if (localVersion === null) localStorage.setItem(onboardingVersionKey, remoteVersion);
          else if (localVersion !== remoteVersion) {
            localStorage.removeItem(onboardingKey);
            localStorage.setItem(onboardingVersionKey, remoteVersion);
            setIntroStage('welcome');
          }
          localStorage.setItem(languageKey, assignedLanguage);
        } catch {}
        if ((result.messages || []).some((m: any) => !m.is_read)) setShowTeacherInbox(true);
      }).catch(() => {});
    }, 2500);
    return () => window.clearInterval(timer);
  }, []);
  // A streak is recorded only after a lesson is completed.
  // Opening Quiz or refreshing the app must never count as a study day.
  useEffect(() => {
    if (tab !== 'leaderboard') return;
    apiFetch('/api/quiz/leaderboard').then((result) => {
      setLeaderboardRows(result.leaderboard || []);
      setMyRank(result.myRank ?? null);
    }).catch(() => {});
  }, [tab, data.xp]);
  useEffect(() => { const old = document.body.style.overflow; document.body.style.overflow = 'hidden'; return () => { document.body.style.overflow = old; }; }, []);
  const beginLesson = async (cat: string, idx = levelIndex) => {
    if (!isPremium && (cat.toLowerCase().includes('ielts') || cat === 'Writing Task 1' || cat === 'Writing Task 2')) { setTab('premium'); setPremiumOrderMessage('Этот модуль доступен в NEX Premium.'); return; }
    lessonStartedRef.current = false;
    setLevelIndex(idx); setCategory(cat); setQIndex(0); setPicked(null); setLessonAnswers([]); setCustomQuestions(null);
    trackEvent('lesson_start', { level: courseLevels[idx].name, topic: cat, detail: cat });
    setLoadingLesson(true); setTab('lesson');
    try {
      const generated = await apiFetch('/api/quiz/practice', {
        method: 'POST',
        body: JSON.stringify({ level: courseLevels[idx].name, category: cat, language: learningLanguage }),
      });
      const validQuestions = Array.isArray(generated.questions)
        ? generated.questions.filter((item: any) =>
            item && typeof item.prompt === 'string' && item.prompt.trim() &&
            Array.isArray(item.options) && item.options.length >= 2 &&
            Number.isInteger(item.answer) && item.answer >= 0 && item.answer < item.options.length &&
            item.options.every((option: unknown) => typeof option === 'string') &&
            typeof item.note === 'string'
          )
        : [];
      if (learningLanguage==='en' && validQuestions.length>=3 && !lessonStartedRef.current) {
        setCustomQuestions(validQuestions);
        trackEvent('question_view', { question: validQuestions[0].prompt });
      } else if (fallbackQuestions[0]) {
        trackEvent('question_view', { question: fallbackQuestions[0].prompt });
      }
    } catch {
      // Built-in question banks remain available when the practice API is offline.
    } finally {
      setLoadingLesson(false);
    }
  };
  const finishRound = (answers: boolean[], total: number, label: string) => {
    const score = answers.filter(Boolean).length;
    trackEvent('lesson_complete', { detail: score + '/' + total + ' correct' });
    const bonus = score === total ? 30 : score / total >= 0.8 ? 15 : 0;
    const today = (() => { const d = new Date(); return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-'); })();
    const protectedStreak = NEX_BOOST_FLAGS.streakFreeze && consumeBoostFreezeIfNeeded(data.lastDay, today);
    recordBoostLesson();
    setLastResult({ score, total, label });
    setData(prev => {
      const key=courseLevels[levelIndex].name+':'+label;
      const done = prev.done.includes(key) ? prev.done : [...prev.done, key];
      const completedTopics=courseLevels[levelIndex].categories.filter(topic=>done.includes(courseLevels[levelIndex].name+':'+topic)).length;
      const requiredTopics=courseLevels[levelIndex].categories.length;
      const nextUnlocked = score / total >= .7 && completedTopics >= requiredTopics ? Math.min(courseLevels.length - 1, Math.max(prev.unlocked, levelIndex + 1)) : prev.unlocked;
      const achievements = new Set(prev.achievements);
      if (prev.completed === 0) achievements.add('first');
      if (score === total) achievements.add('perfect');
      if (done.length >= 5) achievements.add('five');
      const yesterdayDate = new Date(today + 'T00:00:00.000Z');
      yesterdayDate.setUTCDate(yesterdayDate.getUTCDate() - 1);
      const yesterday = yesterdayDate.toISOString().slice(0, 10);
      const streak = prev.lastDay === today ? prev.streak : prev.lastDay === yesterday ? prev.streak + 1 : protectedStreak ? prev.streak : 1;
      const activityDays = [...new Set([...(prev.activityDays || []), ...(protectedStreak ? [yesterday] : []), today])].slice(-365);
      return { ...prev, activityDays, xp: prev.xp + score * 20 + 10 + bonus, completed: prev.completed + 1, streak, lastDay: today, unlocked: nextUnlocked, done, achievements: [...achievements], correct: prev.correct + score, total: prev.total + total };
    });
    setTab('home');
  };
  const selectOption = (idx: number) => {
    if (picked !== null) return;
    lessonStartedRef.current = true;
    setPicked(idx);
    const correct = idx === question.answer;
    recordBoostAnswer(question.word ? { word: question.word, translation: question.translation || '', level: activeLevel.name } : undefined, correct);
    if (NEX_BOOST_FLAGS.haptics && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') navigator.vibrate(correct ? 18 : [12, 30, 12]);
    if (NEX_BOOST_FLAGS.answerSounds) { if (correct) nexAudio.playChime('gift'); else nexAudio.playReceiveSound(); }
    trackEvent('answer', { question: question.prompt, selectedAnswer: question.options[idx], correctAnswer: question.options[question.answer], correct, detail: question.word ? question.word + ' — ' + (question.translation || '') : '' });
    const next = [...lessonAnswers, correct];
    setLessonAnswers(next);
    if (question.word && !correct) setData(p => ({ ...p, missed: p.missed.includes(question.word!) ? p.missed : [...p.missed, question.word!] }));
    if (question.word && !data.words.some(w => w.word === question.word)) setData(p => ({ ...p, words: [...p.words, { word: question.word!, translation: question.translation || '', date: new Date().toISOString() }] }));
    window.setTimeout(() => {
      if (qIndex + 1 >= currentQuestions.length) finishRound(next, currentQuestions.length, category);
      else { setQIndex(i => i + 1); setPicked(null); trackEvent('question_view', { question: currentQuestions[qIndex + 1]?.prompt || '' }); }
    }, correct ? 1250 : 1750);
  };
  const submitHomework = async () => {
    const submission = homeworkText.trim();
    if (submission.length < 8 || homeworkBusy) return;
    setHomeworkBusy(true); setHomeworkError(''); setHomeworkResult('');
    try {
      const result = await apiFetch('/api/quiz/homework', { method: 'POST', body: JSON.stringify({ level: activeLevel.name, topic: 'Домашнее задание', language: learningLanguage, submission }) });
      setHomeworkResult(result.analysis || 'Проверка завершена.');
      setHomeworkText('');
    } catch (error: any) {
      setHomeworkError(error?.message || 'Не удалось проверить работу. Попробуй ещё раз.');
    } finally { setHomeworkBusy(false); }
  };
  const submitPremiumOrder = async (plan: any) => {
    if (premiumBusy) return;
    if (premiumReason.trim().length < 5) { setPremiumOrderMessage('Напиши, какие Premium-функции тебе нужны и зачем.'); return; }
    setPremiumBusy(true); setPremiumOrderMessage('Создаём заявку…'); setPremiumOrderUrl('');
    try {
      const result = await apiFetch('/api/telegram-orders', { method: 'POST', body: JSON.stringify({ itemType: 'premium_plan', itemId: plan.id, reason: premiumReason }) });
      setPremiumOrderUrl(result.telegramUrl || '');
      setPremiumOrderMessage('Заявка #' + result.orderId + ' создана. Администратор увидит тариф и твою причину покупки. Для продолжения открой Telegram.');
    } catch (error: any) { setPremiumOrderMessage(error?.message || 'Не удалось создать заявку.'); }
    finally { setPremiumBusy(false); }
  };
  const markTeacherMessageRead = async (id: number) => {
    try {
      await apiFetch('/api/quiz/messages/read', { method: 'POST', body: JSON.stringify({ id }) });
      setTeacherMessages(prev => prev.map(m => m.id === id ? { ...m, is_read: 1 } : m));
    } catch {}
  };
  const shareBattle = async () => { const url = window.location.origin; try { if (navigator.share) await navigator.share({ title: 'NEX Quiz', text: 'Join me in NEX Quiz!', url }); else await navigator.clipboard.writeText(url); } catch {} };
  const onStartTouch = (e: React.TouchEvent) => { const touch = e.changedTouches[0]; if (touch) setTouchStart({ x: touch.clientX, y: touch.clientY }); };
  const onMoveTouch = (e: React.TouchEvent) => {
    if (!touchStart) return;
    const touch = e.changedTouches[0];
    if (!touch) return;
    const dy = touch.clientY - touchStart.y;
    const dx = touch.clientX - touchStart.x;
    const main = e.currentTarget.querySelector('main');
    const atTop = !main || main.scrollTop <= 0;
    // Stop pull-to-refresh/downward drag at the top without interfering with normal vertical scrolling or left swipes.
    if (atTop && dy > 8 && dy > Math.abs(dx) * 1.15 && e.cancelable) e.preventDefault();
  };

  const exitQuiz = (direction: 'left' = 'left') => {
    if (isExiting) return;
    setExitDirection(direction);
    setIsExiting(true);
    nexAudio.playReceiveSound();
    window.setTimeout(() => onExit(), 720);
  };
  const onEndTouch = (e: React.TouchEvent) => {
    if (!touchStart) return;
    const touch = e.changedTouches[0];
    if (!touch) { setTouchStart(null); return; }
    const dy = touch.clientY - touchStart.y;
    const dx = touch.clientX - touchStart.x;
    const target = e.target as HTMLElement;
    const horizontalScroller = target.closest('[data-horizontal-scroll], [class*="overflow-x-auto"], [class*="overflow-x-scroll"]');
    const leftSwipeExit = !horizontalScroller && dx < -105 && Math.abs(dx) > Math.abs(dy) * 1.35;
    if (leftSwipeExit) exitQuiz('left');
    setTouchStart(null);
  };
  const nav = [{ id: 'home' as Tab, label: 'Главная', icon: Home }, { id: 'premium' as Tab, label: 'Premium', icon: Crown }, { id: 'leaderboard' as Tab, label: 'Рейтинг', icon: Trophy }, { id: 'profile' as Tab, label: 'Профиль', icon: UserRound }];
  const addWord = (word: string, translation: string) => setData(p => p.words.some(w => w.word === word) ? p : { ...p, words: [...p.words, { word, translation, date: new Date().toISOString() }] });
  const renderHome = () => {
    
;
    if (introStage) {
      const languageSlides = {
        en: {
          welcome: { eyebrow: 'NEX ENGLISH · START HERE', title: 'Английский, который открывает возможности', body: 'Построй уверенную базу, научись свободно выражать мысли и постепенно подготовься к IELTS.', glyph: 'A', tag: 'ENGLISH PATH', points: ['Слова и выражения', 'Грамматика без зубрёжки', 'Чтение и аудирование'] },
          language: { eyebrow: 'ТВОЙ ФОРМАТ ОБУЧЕНИЯ', title: 'Понимай каждую тему', body: 'На начальных уровнях будут русские подсказки и объяснения. По мере роста уровня английского станет больше.', glyph: 'Aa', tag: 'LEARN SMARTER', points: ['Простое объяснение на русском', 'Примеры из реальных ситуаций', 'Постепенный переход на English'] },
          level: { eyebrow: 'ТВОЯ ДОРОЖНАЯ КАРТА', title: 'От Beginner до IELTS', body: 'Начни с подходящего уровня. Открывай следующий этап по мере практики, а не просто листай закрытый список.', glyph: '7', tag: '7 STAGES', points: ['Beginner → Elementary', 'Pre-Intermediate → Intermediate', 'Pre-IELTS → IELTS'] },
          features: { eyebrow: 'КАЖДЫЙ ДЕНЬ — ПРОГРЕСС', title: 'Учись в своём ритме', body: 'После каждого ответа увидишь результат и объяснение. Полезные слова попадут в словарь, а занятия сохранят твой прогресс.', glyph: '✦', tag: 'YOUR PROGRESS', points: ['XP и ежедневная серия', 'Личный словарь и повторение', 'Результаты и достижения'] }
        },
        ja: {
          welcome: { eyebrow: 'NEX 日本語 · はじめよう', title: 'Открой для себя японский язык', body: 'Начни с японской письменности, научись читать первые слова и постепенно переходи к настоящим диалогам.', glyph: 'あ', tag: 'JAPANESE PATH', points: ['Хирагана и катакана', 'Первые кандзи', 'Слова и повседневные фразы'] },
          language: { eyebrow: 'ПОНЯТНЫЕ ОБЪЯСНЕНИЯ', title: 'Японский — шаг за шагом', body: 'Все новые знаки сопровождаются чтением и переводом. Грамматика объясняется на русском, а японские примеры помогают привыкнуть к языку.', glyph: '日本', tag: 'START WITH BASICS', points: ['Знак → чтение → значение', 'Ромадзи для первых шагов', 'Примеры с переводом'] },
          level: { eyebrow: 'ТВОЯ ДОРОЖНАЯ КАРТА', title: 'От JLPT N5 до N1', body: 'Сначала освоишь хирагану и базовые конструкции, затем будешь расширять словарь и читать более сложные тексты.', glyph: 'N5', tag: '5 JLPT LEVELS', points: ['N5 · основы и хирагана', 'N4–N3 · уверенная база', 'N2–N1 · продвинутый японский'] },
          features: { eyebrow: 'ПРАКТИКА КАЖДЫЙ ДЕНЬ', title: 'Запоминай через практику', body: 'Тренируй чтение, кандзи, грамматику и полезные фразы. Сохраняй новые слова и возвращайся к ним для повторения.', glyph: '漢', tag: 'DAILY PRACTICE', points: ['Kana и Kanji тренировки', 'Словарь с переводом', 'XP, серия и прогресс'] }
        },
        ko: {
          welcome: { eyebrow: 'NEX 한국어 · 시작해요', title: 'Твой первый шаг в корейском', body: 'Познакомься с хангылем, научись читать слоги и собирать первые фразы для повседневного общения.', glyph: '한', tag: 'KOREAN PATH', points: ['Хангыль и чтение слогов', 'Базовая грамматика', 'Полезные фразы'] },
          language: { eyebrow: 'ОБУЧЕНИЕ БЕЗ ПУТАНИЦЫ', title: 'Разбирай корейский понятно', body: 'Каждая тема сопровождается русским объяснением, произношением и короткими примерами. Новые окончания изучаются постепенно.', glyph: '가', tag: 'HANGUL FIRST', points: ['Буквы и составление слогов', 'Произношение и перевод', 'Примеры с объяснениями'] },
          level: { eyebrow: 'ТВОЯ ДОРОЖНАЯ КАРТА', title: 'От TOPIK I к TOPIK II', body: 'Пройдёшь путь от простых приветствий до понимания связных диалогов и текстов на корейском.', glyph: '1급', tag: 'TOPIK TRACK', points: ['1–2급 · начальный уровень', '3–4급 · средний уровень', '5–6급 · продвинутый уровень'] },
          features: { eyebrow: 'ПРАКТИКА КАЖДЫЙ ДЕНЬ', title: 'Закрепляй то, что выучил', body: 'Тренируй слова, окончания и чтение. Сохраняй полезные выражения в личный словарь и следи за своим прогрессом.', glyph: '한국', tag: 'DAILY PRACTICE', points: ['Слова и грамматические формы', 'Фразы для реальных ситуаций', 'XP, серия и достижения'] }
        }
      }[learningLanguage];
      const stages = ['welcome', 'language', 'level', 'features'] as const;
      const slideIndex = stages.indexOf(introStage as typeof stages[number]);
      const slides = languageSlides[introStage as keyof typeof languageSlides] || languageSlides.welcome;
      const slide = slides;
      const transitionTo = (stage: typeof stages[number]) => {
        if (onboardingTransition === 'out') return;
        setOnboardingTransition('out');
        window.setTimeout(() => {
          setIntroStage(stage);
          setOnboardingTransition('in');
          window.setTimeout(() => setOnboardingTransition('idle'), 1080);
        }, 520);
      };
      const next = () => {
        if (onboardingTransition === 'out') return;
        const nextStage = stages[slideIndex + 1];
        if (nextStage) transitionTo(nextStage);
        else {
          // Keep the final slide above the already-mounted Quiz home, then dissolve it away.
          try { localStorage.setItem(onboardingKey, 'done'); } catch {}
          setHandoffSlide(slide);
          setOnboardingHandoff(true);
          setIntroStage(null);
          setOnboardingTransition('in');
          window.setTimeout(() => {
            setOnboardingHandoff(false);
            setHandoffSlide(null);
            setOnboardingTransition('idle');
          }, 1520);
        }
      };
      const previous = () => {
        if (slideIndex > 0) transitionTo(stages[slideIndex - 1]);
      };
      return <section key={learningLanguage + '-' + introStage} className={'nex-language-intro lang-' + learningLanguage + ' stage-' + introStage + ' ' + (onboardingTransition === 'out' ? 'is-leaving' : 'is-entering')} aria-label="Знакомство с курсом">
        <div className="nex-language-intro-orbit nex-language-intro-orbit-one" aria-hidden="true"/>
        <div className="nex-language-intro-orbit nex-language-intro-orbit-two" aria-hidden="true"/>
        <div className="nex-language-intro-content">
          <div className="nex-language-intro-top"><span>NEX <i>LEARNING</i></span><span>{String(slideIndex + 1).padStart(2, '0')} / 04</span></div>
          <div className={'nex-language-intro-art lang-' + learningLanguage}><div className="nex-language-intro-art-glow"/><span>{slide.glyph}</span><i>{slide.tag}</i></div>
          <p className="nex-language-intro-eyebrow">{slide.eyebrow}</p>
          <h1>{renderLanguageText(slide.title, learningLanguage)}</h1>
          <p className="nex-language-intro-body">{renderLanguageText(slide.body, learningLanguage)}</p>
          <div className="nex-language-intro-points">{slide.points.map((point,index)=><div key={point} style={{animationDelay:(index*75)+'ms'}}><span>{String(index+1).padStart(2,'0')}</span><span className="nex-language-intro-point-copy">{renderLanguageText(point, learningLanguage)}</span><Check size={15}/></div>)}</div>
          <div className="nex-language-intro-progress">{stages.map((stage,index)=><span key={stage} className={index===slideIndex?'active':index<slideIndex?'passed':''}/>)}</div>
          <div className="nex-language-intro-actions">{slideIndex>0&&<button type="button" className="nex-language-intro-back" onClick={previous}>Назад</button>}<button type="button" className="nex-language-intro-next" onClick={next}>{slideIndex===3?'Начать обучение':'Продолжить'} <ChevronRight size={18}/></button></div>
          <p className="nex-language-intro-hint">МОЖНО ВЕРНУТЬСЯ К ЭТИМ ТЕМАМ В ПРОФИЛЕ</p>
        </div>
      </section>;
    }
    const topics=courseLevels[Math.min(data.unlocked,courseLevels.length-1)].categories.slice(0,4);
    const unread = teacherMessages.filter(m => !m.is_read).length;
    return <div className={'nex-quiz-home space-y-4 pb-5 ' + (onboardingTransition === 'in' ? 'nex-quiz-home-enter' : '')}>
      {onboardingHandoff && handoffSlide && createPortal(<div className={'nex-onboarding-handoff lang-' + learningLanguage} aria-hidden="true">
        <div className="nex-onboarding-handoff-wash"/>
        <div className="nex-onboarding-handoff-content">
          <span className="nex-onboarding-handoff-glyph">{handoffSlide.glyph}</span>
          <small>{handoffSlide.eyebrow}</small>
          <strong>{renderLanguageText(handoffSlide.title, learningLanguage)}</strong>
          <p>{renderLanguageText(handoffSlide.body, learningLanguage)}</p>
        </div>
      </div>, document.body)}
      {isAdmin && <button type="button" onClick={() => { setOwnLanguageError(''); setShowOwnLanguagePicker(true); }} className="flex w-full items-center justify-between rounded-2xl border border-white/15 bg-white/[0.045] px-4 py-3 text-left transition-colors active:bg-white/10"><span className="flex items-center gap-3"><span className="grid h-9 w-9 place-items-center rounded-xl bg-white/10 text-lg">🌐</span><span><span className="block text-xs font-bold text-white">Мой язык обучения</span><span className="mt-0.5 block text-[10px] text-white/45">Сейчас: {learningLanguage==='ja'?'🇯🇵 Японский':learningLanguage==='ko'?'🇰🇷 Корейский':'🇬🇧 Английский'}</span></span></span><span className="text-xs font-semibold text-white/70">Изменить</span></button>}
      {showOwnLanguagePicker && isAdmin && createPortal(<div className="nex-own-language-overlay" onClick={() => !ownLanguageSaving && setShowOwnLanguagePicker(false)}><section role="dialog" aria-modal="true" aria-label="Выбор языка обучения" onClick={(e)=>e.stopPropagation()} className="nex-own-language-dialog"><button type="button" aria-label="Закрыть" onClick={()=>setShowOwnLanguagePicker(false)} disabled={ownLanguageSaving} className="nex-own-language-close">×</button><div className="nex-own-language-heading"><div className="nex-own-language-kicker"><Sparkles size={13}/> PERSONAL LEARNING PATH</div><h3>Выбери свой язык</h3><p>Для каждого языка — отдельная программа, уровни и упражнения</p></div><div className="nex-own-language-options">{[{value:'en' as LearningLanguage,flag:'🇬🇧',glyph:'Aa',label:'Английский',detail:'От первых слов до IELTS',meta:'7 уровней · Grammar · Vocabulary',tone:'english'},{value:'ja' as LearningLanguage,flag:'🇯🇵',glyph:'あ',label:'Японский',detail:'Хирагана, кандзи и JLPT',meta:'N5 → N1 · Kana · Kanji',tone:'japanese'},{value:'ko' as LearningLanguage,flag:'🇰🇷',glyph:'한',label:'Корейский',detail:'Хангыль и подготовка к TOPIK',meta:'1급 → 6급 · Hangul · Grammar',tone:'korean'}].map(item=><button key={item.value} type="button" disabled={ownLanguageSaving} onClick={()=>changeOwnLearningLanguage(item.value)} className={`nex-own-language-option tone-${item.tone} ${learningLanguage===item.value?'is-selected':''}`}><span className="nex-own-language-glyph"><span>{item.glyph}</span><i>{item.flag}</i></span><span className="nex-own-language-copy"><strong>{item.label}</strong><small>{item.detail}</small><em>{item.meta}</em></span><span className="nex-own-language-check">{ownLanguageSaving?'…':learningLanguage===item.value?'✓':<ChevronRight size={18}/>}</span></button>)}</div>{ownLanguageError && <p role="alert" className="nex-own-language-error">{ownLanguageError}</p>}<p className="nex-own-language-footnote">После выбора откроется отдельная презентация выбранного курса. Объяснения — на русском.</p></section></div>,document.body)}
      <section className="nex-quiz-language-hero flex items-center justify-between gap-3 rounded-[24px] border border-white/15 p-4">
        <div className="min-w-0"><div className="nex-quiz-language-kicker"><span className="nex-quiz-language-glyph">{learningLanguage==="ja"?"あ":learningLanguage==="ko"?"한":"Aa"}</span><span>{learningLanguage==="ja"?"NEX 日本語":learningLanguage==="ko"?"NEX 한국어":"NEX ENGLISH"}</span></div><h1 className="mt-2 text-2xl font-black">Приветствуем!</h1><p className="mt-1 text-xs text-white/65">{courseLevels[Math.min(data.unlocked,courseLevels.length-1)].name} · твой учебный маршрут</p></div>
        <div className="nex-quiz-language-streak shrink-0 rounded-2xl border px-4 py-3 text-center"><Flame size={22} className="mx-auto"/><div className="mt-1 text-xl font-black tabular-nums">{data.streak}</div><div className="text-[9px]">дней подряд</div></div>
      </section>
{learningLanguage==='ja' && <section className="nex-quiz-language-japanese-tools grid grid-cols-2 gap-3"><button onClick={()=>beginLesson('Hiragana',0)} className="nex-quiz-language-tool min-h-[132px] rounded-[24px] border border-white/15 bg-white/[0.07] p-4 text-left transition active:scale-[.98]"><span className="text-3xl font-black">あ</span><strong className="mt-3 block text-base">Kana · ひらがな</strong><span className="mt-1 block text-[11px] leading-relaxed text-white/50">Хирагана: чтение и практика</span></button><button onClick={()=>beginLesson('Kanji',0)} className="nex-quiz-language-tool min-h-[132px] rounded-[24px] border border-white/15 bg-white/[0.07] p-4 text-left transition active:scale-[.98]"><span className="text-3xl font-black">漢</span><strong className="mt-3 block text-base">Kanji · 漢字</strong><span className="mt-1 block text-[11px] leading-relaxed text-white/50">Значения, чтения и примеры</span></button></section>}
      <button onClick={()=>setShowPlacementTest(true)} className="nex-quiz-language-placement flex w-full items-center justify-between rounded-[20px] border border-white/15 bg-white/[0.06] px-4 py-3 text-left"><span><strong className="block text-sm">Пройти тест на уровень</strong><span className="mt-1 block text-[11px] text-white/45">Определим, с чего лучше начать</span></span><ChevronRight size={18}/></button>
      <button type="button" onClick={()=>setTab('speaking')} className="nex-speaking-entry group relative flex w-full items-center gap-4 overflow-hidden rounded-[24px] border p-4 text-left">
        <span className="nex-speaking-entry-glow" aria-hidden="true"/>
        <span className="nex-speaking-entry-icon"><Mic size={24}/></span>
        <span className="nex-speaking-entry-copy min-w-0 flex-1"><span className="flex items-center gap-2"><strong className="text-base font-black">Speaking</strong><span className="nex-speaking-entry-pill">SPEAKING PRACTICE</span></span><span className="mt-1 block text-[11px] leading-relaxed text-white/70">Говори на {learningLanguage==='ja'?'японском':learningLanguage==='ko'?'корейском':'английском'} и развивай уверенную речь</span></span>
        <span className="nex-speaking-entry-arrow"><ChevronRight size={20}/></span>
      </button>
      <button onClick={() => beginLesson(courseLevels[Math.min(data.unlocked,courseLevels.length-1)].categories[0],Math.min(data.unlocked,courseLevels.length-1))} className="nex-quiz-start-lesson nex-quiz-language-primary flex w-full items-center justify-between rounded-[24px] py-4 pl-4 pr-5 text-left transition active:scale-[.985]"><span className="flex items-center gap-3"><span className="grid h-12 w-12 place-items-center rounded-2xl bg-black text-white"><GraduationCap size={24}/></span><span><strong className="block text-base">{data.completed === 0 ? 'Перейти к 1 заданию' : 'Продолжить обучение'}</strong><span className="mt-1 block text-[11px] text-black/55">{courseLevels[Math.min(data.unlocked,courseLevels.length-1)].name} · короткая практика каждый день</span></span></span><ChevronRight size={20}/></button>
      <section className="nex-quiz-language-lessons rounded-[24px] border border-white/15 bg-white/[0.035] p-4"><div className="flex items-center justify-between"><div><h2 className="text-sm font-black">Твои занятия</h2><p className="mt-1 text-[11px] text-white/45">Выбери навык для практики</p></div><BookOpen size={19} className="text-white/70"/></div><div className="mt-3 grid grid-cols-2 gap-2">{topics.map(topic=>{const Icon=TOPIC_ICONS[topic]||BookOpen;return <button key={topic} onClick={()=>beginLesson(topic,data.unlocked)} className="nex-quiz-language-topic flex min-h-[58px] items-center gap-2 rounded-2xl border border-white/15 bg-white/[0.045] p-3 text-left text-xs font-bold transition hover:bg-white/[0.09]"><Icon size={17}/><span className="min-w-0 flex-1">{topic}</span><ChevronRight size={14} className="text-white/45"/></button>;})}</div><button onClick={()=>setTab('levels')} className="mt-3 w-full rounded-xl border border-white/15 bg-white/[0.04] py-3 text-xs font-bold text-white/75">Весь маршрут обучения</button></section>
      <section className="grid grid-cols-2 gap-3">
        <button onClick={()=>setTab('homework')} className="rounded-[22px] border border-white/15 bg-white/[0.045] p-4 text-left"><BookOpen size={20}/><strong className="mt-3 block text-sm">Домашнее задание</strong><span className="mt-1 block text-[10px] text-white/45">Практика и проверка</span></button>
        <button onClick={()=>setShowTeacherInbox(true)} className="rounded-[22px] border border-white/15 bg-white/[0.045] p-4 text-left"><MessageSquare size={20}/><strong className="mt-3 block text-sm">Доска учителя</strong><span className="mt-1 block text-[10px] text-white/45">{unread ? unread + ' новых сообщения' : 'Задания и уведомления'}</span></button>
      </section>
      <section className="flex items-center justify-between rounded-2xl border border-white/12 bg-white/[0.025] p-4"><div><div className="text-sm font-bold">Мой словарь</div><div className="mt-1 text-[11px] text-white/45">{data.words.length} сохранённых слов</div></div><button onClick={()=>setTab('words')} className="rounded-xl border border-white/15 bg-white/[0.06] p-2"><ChevronRight size={18}/></button></section>
    </div>;
  };
  const renderLevels = () => {
    const lv = courseLevels[Math.min(data.unlocked, courseLevels.length - 1)];
    const completedTopics = lv.categories.filter((topic) => data.done.includes(lv.name + ':' + topic)).length;
    const progress = Math.round(completedTopics / lv.categories.length * 100);
    return <div className="space-y-5">
      <section className="relative overflow-hidden rounded-[28px] border border-violet-300/20 bg-gradient-to-br from-[#29245b] via-[#171d42] to-[#103d4a] p-5 shadow-[0_18px_55px_rgba(76,55,180,.18)]">
        <div className="text-[10px] font-bold uppercase tracking-[.22em] text-cyan-200">ТВОЙ МАРШРУТ</div>
        <h1 className="mt-2 text-3xl font-black">Обучение</h1>
        <p className="mt-2 text-sm text-white/60">Не нужно выбирать уровень вручную. NEX открывает следующий этап, когда ты освоишь текущие темы.</p>
        <div className="mt-5 flex items-end justify-between"><div><div className="text-xs text-white/45">Текущий этап</div><div className="mt-1 text-xl font-black">{lv.name} <span className="text-sm text-cyan-200">{lv.short}</span></div></div><div className="text-right text-xs text-white/45">{completedTopics}/{lv.categories.length} тем</div></div>
        <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-black/30"><div className="h-full rounded-full bg-gradient-to-r from-violet-300 to-cyan-200 transition-all duration-500" style={{width:progress+'%'}}/></div>
        <p className="mt-2 text-[10px] text-white/45">{progress}% этапа завершено · Для перехода нужно пройти все темы и набрать не менее 70% в каждой контрольной работе.</p>
      </section>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {lv.categories.map((topic, index) => {
          const done = data.done.includes(lv.name + ':' + topic);
          const locked = !isPremium && (topic.toLowerCase().includes('ielts') || topic === 'Writing Task 1' || topic === 'Writing Task 2');
          const Icon = TOPIC_ICONS[topic] || BookOpen;
          return <button key={topic} onClick={() => locked ? setTab('premium') : beginLesson(topic, data.unlocked)} className="group rounded-2xl border border-white/10 bg-white/[0.045] p-4 text-left transition hover:border-violet-300/30 hover:bg-white/[0.08] active:scale-[.99]">
            <div className="flex items-center gap-3"><span className="grid h-11 w-11 place-items-center rounded-xl bg-[#2aabee]/15 text-violet-100"><Icon size={20}/></span><span className="min-w-0 flex-1"><span className="block text-sm font-bold">{topic}</span><span className="mt-1 block text-[10px] text-white/40">{done?'Тема пройдена':'Практика · задания по твоему этапу'}</span></span>{locked?<Lock size={17} className="text-amber-200"/>:done?<Check size={18} className="text-emerald-200"/>:<ChevronRight size={18} className="text-white/35 group-hover:translate-x-1"/>}</div>
          </button>;
        })}
      </div>
      {data.unlocked < courseLevels.length - 1 && <div className="rounded-2xl border border-white/10 bg-white/[0.025] p-4"><div className="flex items-center gap-2 text-xs font-bold text-white/65"><Lock size={15}/> Следующий этап закрыт</div><div className="mt-1 text-sm font-bold">{courseLevels[data.unlocked + 1].name} · {courseLevels[data.unlocked + 1].short}</div><p className="mt-1 text-xs text-white/40">Пройди все темы текущего этапа с результатом от 70%, чтобы открыть следующий.</p></div>}
    </div>;
  };
  const renderLeaderboard = () => <div className="space-y-4"><div className="text-center"><div className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-amber-300/10 text-amber-200"><Trophy size={30}/></div><h1 className="mt-3 text-3xl font-black">Leaderboard</h1><p className="mt-1 text-sm text-white/45">Real NEX learners · synced across accounts</p></div><div className="rounded-2xl border border-amber-300/15 bg-amber-300/[0.05] p-4"><div className="flex items-center gap-3"><Crown className="text-amber-200"/><div className="flex-1"><div className="font-bold">Твоё место</div><div className="text-xs text-white/40">{myRank ? 'Среди учеников NEX' : 'Пройди первый урок, чтобы попасть в рейтинг'}</div></div><div className="text-xl font-black text-amber-200">{myRank ? '#'+myRank : '—'}</div></div></div><div className="space-y-2">{leaderboardRows.length===0?<div className="rounded-2xl border border-white/10 p-5 text-center text-xs text-white/45">Пока нет результатов. Стань первым, кто пройдёт урок!</div>:leaderboardRows.map((u:any)=><div key={u.id} className={`flex items-center gap-3 rounded-2xl border p-3 ${u.isMe?'border-violet-300/30 bg-violet-300/10':'border-white/10 bg-white/[0.04]'}`}><div className="grid h-9 w-9 place-items-center rounded-xl bg-white/10 text-sm font-black">{u.rank}</div><div className="min-w-0 flex-1"><div className="truncate text-sm font-bold">{u.isMe?'You':u.full_name}</div><div className="text-[10px] text-white/40">@{u.username} · {u.completed||0} lessons</div></div><div className="text-sm font-black text-amber-200">{u.xp||0} XP</div></div>)}</div><div className="rounded-2xl border border-white/10 bg-white/[0.035] p-5 text-center"><div className="text-4xl">⚔️</div><h3 className="mt-2 font-bold">Пригласить друга</h3><p className="mt-1 text-xs leading-relaxed text-white/45">Учитесь вместе и сравнивайте результаты.</p><button onClick={shareBattle} className="mt-4 w-full rounded-xl bg-gradient-to-r from-violet-600 to-indigo-500 py-3 text-sm font-bold">Invite a friend</button></div></div>;
  const renderProfile = () => <div className="space-y-5"><div className="rounded-[26px] border border-violet-300/15 bg-gradient-to-r from-violet-500/15 to-cyan-400/10 p-5"><div className="text-[10px] font-bold uppercase tracking-[.22em] text-violet-200">ТВОЙ ПРОФИЛЬ</div><h1 className="mt-1 text-2xl font-black">Ученик NEX</h1><p className="mt-1 text-xs text-white/45">Этап {data.unlocked+1} · {courseLevels[Math.min(data.unlocked,courseLevels.length-1)].name}</p></div><div className="grid grid-cols-2 gap-3">{[{label:'Слов в словаре',value:data.words.length,icon:BookOpen},{label:'Уроков завершено',value:data.completed,icon:Check},{label:'Правильных ответов',value:data.correct,icon:Zap},{label:'Текущая серия',value:data.streak+' дн.',icon:Flame}].map(x=>{const Icon=x.icon;return <div key={x.label} className="rounded-2xl border border-white/10 bg-white/[0.04] p-4"><Icon size={18} className="text-violet-200"/><div className="mt-2 text-2xl font-black">{x.value}</div><div className="text-xs text-white/40">{x.label}</div></div>;})}</div><div className="rounded-2xl border border-white/10 bg-white/[0.04] p-5"><div className="text-sm font-bold">Твой текущий этап</div><div className="mt-2 text-2xl font-black text-cyan-200">{courseLevels[data.unlocked].short}</div><p className="mt-1 text-xs leading-relaxed text-white/40">Уровень будет повышаться постепенно после освоения всех тем и контрольных заданий.</p><div className="mt-4 border-t border-white/5 pt-4"><div className="text-xs text-white/45">Точность ответов</div><div className="mt-1 text-xl font-bold">{data.total ? Math.round(data.correct/data.total*100) : 0}%</div></div></div><button onClick={()=>setTab('words')} className="flex w-full items-center justify-between rounded-2xl border border-white/10 bg-white/[0.04] p-4 text-sm font-bold">Мой словарь <ChevronRight size={17}/></button></div>;
  const renderWords = () => {
    const selectedWordLevel = courseLevels[wordLevelIndex]?.name || courseLevels[0].name;
    const levelWords = data.words.filter((w) => (w.level || courseLevels[0].name) === selectedWordLevel);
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
            if (status?.route !== 'nex-vocabulary-v4-20261203') {
              throw new Error('Версия клиента и сервера не совпадает. Обнови Preview из ветки nex-fixes. Код клиента: v4-20261203.');
            }
            setWordProgress(status?.geminiKeyConfigured ? 'Проверяем POST-запрос сервера…' : 'Gemini не подключён — проверяем сервер и готовим встроенные слова…');
            const postProbe = await apiFetch('/api/quiz/vocabulary/probe', { method: 'POST', body: JSON.stringify({ check: true }) });
            if (postProbe?.route !== 'nex-vocabulary-post-probe-v1') {
              throw new Error('POST-проверка сервера не пройдена. Preview не вернул ожидаемый JSON-ответ.');
            }
            setWordProgress('POST работает. Готовим первый пакет слов…');
            const collected: Word[] = [];
            let generationDiagnostic = '';
            let attempts = 0;
            let emptyRetries = 0;
            while (levelWords.length + collected.length < 1000 && attempts < 40) {
              attempts += 1;
              const existing = [...levelWords, ...collected].map(w=>w.word);
              setWordProgress('Пакет ' + attempts + ' из 40 · всего ' + (levelWords.length + collected.length) + ' / 1 000 слов');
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
              if (result?.fallback && (!Array.isArray(result?.words) || result.words.length === 0)) {
                generationDiagnostic = 'Встроенный словарь для этого уровня закончился. Подключи GEMINI_API_KEY в Railway, чтобы продолжить генерацию.';
                break;
              }
              if (!Array.isArray(result?.words) || result.words.length === 0) {
                emptyRetries += 1;
                if (emptyRetries >= 3) throw new Error(lastGenerationError + ' Уже добавленные слова сохранены. Продолжи позже.');
                continue;
              }
              emptyRetries = 0;
              const seen = new Set([...levelWords,...collected].map(w=>w.word.toLowerCase()));
              const returnedWords = Array.isArray(result.words) ? result.words : [];
              const fresh = returnedWords.filter((w:any)=>w.word && w.translation && !seen.has(String(w.word).toLowerCase())).map((w:any)=>({...w,date:new Date().toISOString(),level:selectedWordLevel}));
              collected.push(...fresh);
              if (fresh.length) setData(p=>({...p,words:[...p.words,...fresh]}));
              setWordProgress('Пакет ' + attempts + ': добавлено ' + fresh.length + ' новых слов. Всего в этой загрузке: ' + collected.length + '.');
              trackEvent('word_pack',{level:selectedWordLevel,detail:fresh.length+' новых слов'});
              if (result?.fallback) {
                generationDiagnostic = 'Добавлены слова из встроенного словаря. Для новых AI-пакетов добавь GEMINI_API_KEY в Railway Variables.';
                break;
              }
              if (!fresh.length) {
                generationDiagnostic = 'ИИ вернул только повторяющиеся слова. Сохранённые слова не удалены — нажми продолжить позже.';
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
      <div className="flex gap-2 overflow-x-auto pb-1">{courseLevels.map((level,i)=><button key={level.name} onClick={()=>setWordLevelIndex(i)} className={`shrink-0 rounded-xl px-3 py-2 text-[11px] font-bold ${selectedWordLevel===level.name?'bg-violet-500 text-white':'bg-white/5 text-white/50'}`}>{level.short}</button>)}</div>
      {levelWords.length===0?<div className="rounded-2xl border border-white/10 p-6 text-center text-sm text-white/45">В этом уровне пока нет сохранённых слов. Нажми «Заполнить словарь».</div>:<div className="space-y-2">{levelWords.map(w=><div key={w.word} className="flex items-start gap-3 rounded-2xl border border-white/10 bg-white/[0.04] p-4"><div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-cyan-300/10 text-cyan-200"><Languages size={19}/></div><div className="min-w-0 flex-1"><div className="font-bold">{w.word}</div><div className="text-xs text-cyan-100/70">{w.translation}</div>{w.example&&<div className="mt-1 text-xs italic text-white/45">{w.example}</div>}</div><button onClick={()=>setData(p=>({...p,words:p.words.filter(x=>x.word!==w.word||x.level!==w.level),missed:p.missed.filter(x=>x!==w.word)}))} className="rounded-lg p-2 text-white/35"><X size={16}/></button></div>)}</div>}
    </div>;
  };
  const renderPremium = () => <div className="nex-quiz-premium space-y-5">
    <button onClick={() => setTab('home')} className="flex items-center gap-2 text-xs text-white/45"><ArrowLeft size={15}/> На главную</button>
    <section className="nex-premium-hero relative overflow-hidden rounded-[30px] border border-amber-200/20 bg-gradient-to-br from-[#4a2b16] via-[#28203a] to-[#101b31] p-6">
      <div className="absolute -right-12 -top-12 h-48 w-48 rounded-full bg-amber-300/20 blur-3xl"/>
      <div className="relative"><div className="flex items-center gap-2 text-[10px] font-black tracking-[.25em] text-amber-100"><Crown size={15}/> NEX MEMBERSHIP</div><h1 className="mt-3 text-4xl font-black">NEX <span className="text-amber-200">Premium</span></h1><p className="mt-2 max-w-sm text-sm leading-relaxed text-white/65">Больше практики, расширенная AI-проверка и дополнительные учебные модули.</p>
      <div className="mt-4 inline-flex rounded-full bg-white/10 px-3 py-1.5 text-xs font-bold">{isPremium?'Premium активен':'Free · базовый доступ'}</div></div>
    </section>
    <div className="grid grid-cols-2 gap-3">{[{icon:Brain,title:'AI Homework+',desc:'Расширенный разбор письменных работ'},{icon:GraduationCap,title:'IELTS Studio',desc:'IELTS-модули и экзаменационные задания'},{icon:Sparkles,title:'Smart learning',desc:'Персональные рекомендации и повторение ошибок'},{icon:Star,title:'Progress analytics',desc:'Расширенная аналитика обучения'}].map(item=>{const Icon=item.icon;return <div key={item.title} className="nex-premium-feature rounded-2xl border border-white/10 bg-white/[0.045] p-4"><Icon size={20} className="text-amber-200"/><div className="mt-3 text-sm font-bold">{item.title}</div><p className="mt-1 text-[11px] leading-relaxed text-white/45">{item.desc}</p></div>;})}</div>
    <section className="nex-premium-plans rounded-2xl border border-amber-200/20 bg-amber-100/[0.05] p-5">
      <div className="text-lg font-black">Тарифы для учеников</div><p className="mt-1 text-xs text-white/45">Оплата пока оформляется как заявка через Telegram; Premium включается только после подтверждения администратором.</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">{premiumPlans.length ? premiumPlans.map((plan:any)=><div key={plan.id} className="nex-premium-plan rounded-[22px] border border-amber-100/15 bg-gradient-to-br from-white/[0.08] to-black/20 p-5 shadow-lg transition duration-300 hover:-translate-y-1"><div className="flex items-center justify-between"><div className="text-sm font-bold">{plan.duration_days===365?'Годовой':'Месячный'} Premium</div><Crown size={19} className="text-amber-200"/></div><div className="mt-3 text-3xl font-black tracking-tight text-amber-100">{Number(plan.price_uzs).toLocaleString('ru-RU')} <span className="text-xs font-semibold">сум</span></div><div className="mt-1 text-[10px] text-white/40">{plan.duration_days} дней доступа</div><button disabled={premiumBusy || isPremium || premiumReason.trim().length<5} onClick={()=>submitPremiumOrder(plan)} className="mt-4 w-full rounded-2xl bg-gradient-to-r from-amber-300 to-orange-400 py-3.5 text-xs font-black text-[#26172a] transition active:scale-[.98] disabled:opacity-50">{isPremium?'Premium уже активен':premiumBusy?'Создаём заявку':'Купить Premium'}</button></div>):<div className="rounded-xl bg-white/5 p-4 text-xs text-white/50">Тарифы загружаются. Если они не появились, обнови страницу.</div>}</div>
      <label className="mt-4 block text-xs font-semibold text-white/70">Почему хочешь Premium? Этот ответ увидит администратор в панели заявок.</label>
      <textarea value={premiumReason} onChange={e=>setPremiumReason(e.target.value)} rows={3} maxLength={500} className="mt-2 w-full rounded-xl border border-white/10 bg-black/20 p-3 text-sm text-white outline-none focus:border-amber-200/40" placeholder="Например: мне нужны дополнительные AI-проверки и подготовка к IELTS…"/>
      {premiumOrderMessage&&<p className="mt-3 rounded-xl bg-white/5 p-3 text-xs leading-relaxed text-amber-100/90">{premiumOrderMessage}</p>}
      {premiumOrderUrl&&<a href={premiumOrderUrl} target="_blank" rel="noreferrer" className="mt-3 block rounded-xl bg-[#229ED9] px-4 py-3 text-center text-xs font-black text-white">Открыть Telegram и отправить заявку</a>}
    </section>
    <p className="text-center text-[10px] leading-relaxed text-white/30">Free включает основные занятия и до 2 AI-проверок домашнего задания в день. Premium открывает дополнительные модули и больше проверок.</p>
  </div>;
  const renderHomework = () => <div className="nex-quiz-homework space-y-4"><div className="flex items-center gap-3"><button onClick={()=>setTab('home')} className="rounded-xl bg-white/5 p-2"><ArrowLeft size={17}/></button><div><h1 className="text-2xl font-black">Домашнее задание</h1><p className="text-xs text-white/45">NEX проверит работу и найдёт слабые места</p></div></div><section className="nex-homework-card rounded-[24px] border border-cyan-300/20 bg-gradient-to-br from-[#12364a] to-[#17182d] p-5"><div className="flex items-center gap-3"><div className="grid h-12 w-12 place-items-center rounded-2xl bg-cyan-200/10"><Sparkles size={24} className="text-cyan-100"/></div><div><div className="text-sm font-black">Персональная проверка</div><p className="mt-1 text-[11px] text-white/50">Вставь ответ из задания. ИИ отметит ошибки, объяснит их и предложит короткую тренировку.</p></div></div><textarea value={homeworkText} onChange={e=>setHomeworkText(e.target.value)} rows={7} maxLength={4000} placeholder="Вставь свой ответ на английском…" className="mt-4 w-full rounded-2xl border border-white/10 bg-black/25 p-4 text-sm text-white outline-none placeholder:text-white/25 focus:border-cyan-300/40"/><button disabled={homeworkBusy||homeworkText.trim().length<8} onClick={submitHomework} className="mt-3 w-full rounded-2xl bg-gradient-to-r from-cyan-500 to-violet-500 py-3.5 text-sm font-black disabled:opacity-40">{homeworkBusy?'Проверяем…':'Проверить домашнюю работу'}</button>{homeworkError&&<p className="mt-3 rounded-xl bg-rose-400/10 p-3 text-xs text-rose-200">{homeworkError}</p>}{homeworkResult&&<div className="mt-3 max-h-[55vh] overflow-y-auto rounded-2xl border border-emerald-300/15 bg-emerald-300/[0.06] p-4 text-sm leading-relaxed text-white/80 whitespace-pre-wrap">{homeworkResult}</div>}</section></div>;
  const renderLesson = () => loadingLesson ? <div className="mx-auto flex min-h-[55vh] max-w-xl flex-col items-center justify-center text-center"><div className="grid h-16 w-16 animate-pulse place-items-center rounded-2xl bg-gradient-to-br from-violet-500/30 to-cyan-400/20 text-3xl">✦</div><h2 className="mt-4 text-xl font-black">Готовим твоё занятие…</h2><p className="mt-2 text-xs text-white/45">ИИ подбирает упражнения для уровня {activeLevel.name}.</p><button onClick={()=>setTab('levels')} className="mt-5 rounded-xl bg-white/10 px-4 py-2 text-xs">К уровням</button></div> : <div className="nex-quiz-lesson mx-auto max-w-xl"><button onClick={()=>setTab('levels')} className="mb-6 flex items-center gap-2 text-xs text-white/45"><X size={16}/> Exit lesson</button><div className="mb-3 flex items-center justify-between"><span className="text-xs font-bold text-violet-200">{courseLevels[levelIndex].name} · {category}</span><span className="text-xs text-white/45">{qIndex+1}/{currentQuestions.length}</span></div><div className="mb-7 h-2 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-gradient-to-r from-violet-500 to-cyan-300" style={{width:((qIndex+1)/currentQuestions.length*100)+'%'}}/></div><div className="rounded-[26px] border border-white/10 bg-white/[0.045] p-5 sm:p-7"><div className="text-[10px] font-bold uppercase tracking-[.2em] text-cyan-200">ВЫБЕРИ ПРАВИЛЬНЫЙ ОТВЕТ</div><h2 className="mt-3 text-2xl font-black leading-snug">{question.prompt}</h2>{levelIndex <= 1 && question.promptRu && <p className="mt-2 rounded-xl bg-cyan-300/[0.07] px-3 py-2 text-sm leading-relaxed text-cyan-100/80">{question.promptRu}</p>}<div className="mt-6 space-y-2">{question.options.map((option,i)=><button key={option} disabled={picked!==null} onClick={()=>selectOption(i)} className={`flex w-full items-center gap-3 rounded-xl border p-4 text-left text-sm font-semibold transition ${picked===null?'border-white/10 bg-white/[0.03] hover:bg-white/10':i===question.answer?'border-emerald-300 bg-emerald-500/70 text-white shadow-[0_0_28px_rgba(16,185,129,.62)] ring-2 ring-emerald-300/80':picked===i?'border-rose-300 bg-rose-600/75 text-white shadow-[0_0_28px_rgba(244,63,94,.62)] ring-2 ring-rose-300/80':'border-white/5 opacity-50'}`}><span className="grid h-7 w-7 place-items-center rounded-lg bg-white/5 text-xs">{String.fromCharCode(65+i)}</span><span className="flex-1">{option}</span>{picked!==null&&i===question.answer&&<Check size={17} className="text-emerald-200"/>}</button>)}</div>{picked!==null&&<div role="status" aria-live="polite" className={"mt-4 rounded-2xl border p-4 text-sm leading-relaxed " + (picked===question.answer ? "border-emerald-300 bg-emerald-500/45 text-white shadow-[0_0_38px_rgba(16,185,129,.48)] ring-2 ring-emerald-300/70" : "border-rose-300 bg-rose-600/45 text-white shadow-[0_0_38px_rgba(244,63,94,.48)] ring-2 ring-rose-300/70")}><div className="flex items-center gap-2 font-black">{picked===question.answer ? <><Check size={18}/> Правильно!</> : <><X size={18}/> Не совсем. Правильный ответ:</>}</div>{picked!==question.answer&&<p className="mt-2 font-bold">{question.options[question.answer]}</p>}<p className="mt-2 opacity-90">{question.note}</p><p className="mt-3 text-[11px] font-semibold opacity-65">Следующий вопрос скоро…</p></div>}</div></div>;
  return <div data-exiting={isExiting ? "true" : undefined} data-exit-direction={isExiting ? exitDirection : undefined} onTouchStart={onStartTouch} onTouchMove={onMoveTouch} onTouchEnd={onEndTouch} data-learning-language={learningLanguage} className={"nex-quiz-view nex-claude-quiz nex-quiz-shell absolute inset-0 z-[100] flex flex-col overflow-hidden bg-[#f5f4f2] text-[#17181a] " + (tab === "speaking" ? "is-speaking" : "")}>
    <style>{`.nex-quiz-screen{animation:none}.nex-quiz-view button{transition:background-color .16s ease,border-color .16s ease,color .16s ease,opacity .16s ease}.nex-quiz-view button:active:not(:disabled){opacity:.78}.nex-quiz-view button:focus-visible{outline:2px solid rgba(220,220,220,.8);outline-offset:3px}@keyframes nexQuizOnboardingOut{0%{opacity:1;transform:translate3d(0,0,0) scale(1);filter:blur(0)}100%{opacity:0;transform:translate3d(0,-18px,0) scale(.985);filter:blur(5px)}}@keyframes nexQuizHomeIn{0%{opacity:0;transform:translate3d(0,22px,0) scale(.985);filter:blur(7px)}65%{opacity:1;filter:blur(0)}100%{opacity:1;transform:translate3d(0,0,0) scale(1);filter:blur(0)}}.nex-quiz-onboarding-exit{animation:nexQuizOnboardingOut .42s cubic-bezier(.22,.75,.25,1) both;pointer-events:none}.nex-quiz-home-enter{animation:nexQuizHomeIn .68s cubic-bezier(.2,.7,.2,1) both;will-change:transform,opacity,filter}@media(prefers-reduced-motion:reduce){.nex-quiz-onboarding-exit,.nex-quiz-home-enter{animation-duration:.01ms}}`}</style>

    {!introStage && <header className="nex-quiz-header relative z-30 isolate grid min-h-[58px] shrink-0 grid-cols-3 items-center border-b border-[#ece9e3] bg-[#f5f4f2] px-4 pb-3 pt-3"><div className="flex items-center"><button type="button" onClick={() => tab==='speaking' ? setTab('home') : exitQuiz('left')} aria-label={tab==='speaking'?'Назад к Quiz':'Выйти из NEX Quiz'} className="grid h-10 w-10 place-items-center rounded-xl border border-white/15 bg-white/[0.06] text-white"><ArrowLeft size={19}/></button></div><div className="flex items-center justify-center gap-2 text-xs font-black tracking-[.2em] text-white/90"><span className="grid h-7 w-7 place-items-center rounded-lg bg-gradient-to-br from-[#6c5cff] to-[#3d8bff]"><Zap size={15}/></span>{tab==='speaking'?'NEX SPEAKING':'NEX QUIZ'}</div><div className="flex justify-end">{tab==='speaking'?<span className="rounded-full border border-white/10 bg-white/[0.06] px-3 py-2 text-[10px] font-bold">{learningLanguage==='ja'?'日本語':learningLanguage==='ko'?'한국어':'ENGLISH'}</span>:<div className="nex-streak-counter flex items-center gap-1.5 rounded-full border border-orange-300/35 bg-orange-400/15 px-3 py-2 text-sm font-black text-amber-100"><Flame size={20} fill="#ff8a00" stroke="#ffd166" strokeWidth={2.4}/><span>{data.streak}</span></div>}</div></header>}
    <main className={introStage ? "nex-quiz-onboarding-main relative z-10 min-h-0 flex-1 overflow-y-auto px-4 py-4" : "relative z-10 min-h-0 flex-1 overflow-y-auto overscroll-y-contain px-4 pb-6 pt-4 sm:px-7"} style={{ WebkitOverflowScrolling: 'touch', touchAction: 'pan-y' }}><div key={tab === 'lesson' ? tab + '-' + qIndex : tab} className="mx-auto max-w-3xl nex-quiz-screen">{tab==='home'&&renderHome()}{tab==='speaking'&&<NEXSpeakingView language={learningLanguage} level={activeLevel.name} onClose={()=>setTab('home')}/>}{tab==='levels'&&renderLevels()}{tab==='leaderboard'&&renderLeaderboard()}{tab==='profile'&&renderProfile()}{tab==='premium'&&renderPremium()}{tab==='words'&&renderWords()}{tab==='lesson'&&renderLesson()}{tab==='homework'&&renderHomework()}</div></main>
    {!introStage && tab!=='speaking' && createPortal(<nav aria-label="Quiz navigation" className="nex-bottom-nav-dock nex-quiz-bottom-nav-dock" style={{ gridTemplateColumns: "repeat(4, minmax(0, 1fr))" }}>{nav.map(n=>{const Icon=n.icon;const active=tab===n.id;return <button key={n.id} onClick={()=>setTab(n.id)} aria-current={active?'page':undefined} className={`nex-bottom-nav-item ${active?'is-active':''}`}><span className="nex-bottom-nav-icon"><Icon size={22}/></span><span className="nex-bottom-nav-label">{n.label}</span>{n.id==='leaderboard'&&<span className="sr-only">Middle tab</span>}</button>;})}</nav>, document.body)}
    {showTeacherInbox&&<div className="nex-quiz-inbox-overlay fixed inset-0 z-[125] grid place-items-center bg-black/75 p-4 backdrop-blur-sm"><div className="nex-quiz-inbox-panel w-full max-w-md max-h-[78vh] overflow-y-auto rounded-[26px] border border-white/10 bg-[#17182a] p-5 shadow-2xl"><div className="flex items-center justify-between"><div><div className="text-[10px] font-bold uppercase tracking-[.2em] text-amber-200">Teacher inbox</div><h3 className="mt-1 text-xl font-black">Messages</h3></div><button onClick={()=>setShowTeacherInbox(false)} className="rounded-xl bg-white/10 p-2"><X size={17}/></button></div><div className="mt-4 space-y-3">{teacherMessages.length===0?<p className="text-sm text-white/45">Пока сообщений нет.</p>:teacherMessages.map((m:any)=><button key={m.id} onClick={()=>markTeacherMessageRead(m.id)} className="w-full rounded-2xl border border-white/10 bg-white/[0.05] p-4 text-left"><div className="flex items-center justify-between gap-2"><strong className="text-sm">{m.title}</strong>{!m.is_read&&<span className="rounded-full bg-cyan-300/15 px-2 py-1 text-[9px] font-bold text-cyan-100">NEW</span>}</div><p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-white/70">{m.body}</p><p className="mt-2 text-[10px] text-white/35">{formatNexDateTime(m.created_at)}</p></button>)}</div></div></div>}
    {showPlacementTest && NEX_PLACEMENT_TEST_ENABLED && <PlacementTest language={learningLanguage} onClose={()=>setShowPlacementTest(false)} onStartLevel={(level)=>{const targetIndex=learningLanguage==='en'?(level==='A1'?1:level==='A2'?2:level==='B1'?3:4):learningLanguage==='ja'?({N5:0,N4:1,N3:2,N2:3,N1:4} as Record<string,number>)[level]??0:({'TOPIK 1':0,'TOPIK 2':1,'TOPIK 3':2,'TOPIK 4':3,'TOPIK 5':4} as Record<string,number>)[level]??0;setShowPlacementTest(false);setLevelIndex(targetIndex);setData(prev=>({...prev,unlocked:Math.max(prev.unlocked,targetIndex)}));setTab('home');setIntroStage(null);}}/>}
  </div>;
}
