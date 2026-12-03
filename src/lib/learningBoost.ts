export const NEX_BOOST_FLAGS = {
  dailyGoals: true,
  achievements: true,
  streakFreeze: true,
  spacedRepetition: true,
  haptics: true,
  answerSounds: true,
} as const;

export type BoostWord = { word: string; translation: string; level?: string; example?: string };
export type BoostState = {
  day: string;
  dailyGoal: number;
  completedToday: number;
  freezeCount: number;
  freezeClaimedAt: number;
  reviews: Record<string, { dueAt: number; interval: number; repetitions: number; translation: string; level?: string }>;
};

const STORAGE_KEY = 'nex-learning-boost-v1';
const dayKey = () => new Date().toISOString().slice(0, 10);
const defaults = (): BoostState => ({ day: dayKey(), dailyGoal: 1, completedToday: 0, freezeCount: 0, freezeClaimedAt: 0, reviews: {} });

export function readBoostState(): BoostState {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    const state = { ...defaults(), ...raw };
    if (state.day !== dayKey()) return { ...state, day: dayKey(), completedToday: 0 };
    return state;
  } catch { return defaults(); }
}

export function writeBoostState(state: BoostState) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch {}
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('nex-boost-change'));
}

export function recordBoostLesson() {
  const state = readBoostState();
  writeBoostState({ ...state, day: dayKey(), completedToday: state.completedToday + 1 });
}

export function recordBoostAnswer(word: BoostWord | undefined, correct: boolean) {
  if (!word?.word || !NEX_BOOST_FLAGS.spacedRepetition) return;
  const state = readBoostState();
  const key = word.word.trim().toLowerCase();
  const old = state.reviews[key];
  const repetitions = correct ? (old?.repetitions || 0) + 1 : 0;
  const interval = correct ? [1, 3, 7, 14, 30][Math.min(repetitions - 1, 4)] : 0;
  state.reviews[key] = {
    dueAt: Date.now() + (correct ? interval * 86400000 : 0),
    interval,
    repetitions,
    translation: word.translation || old?.translation || '',
    level: word.level || old?.level,
  };
  writeBoostState(state);
}

export function recordBoostReview(word: string, knewIt: boolean) {
  const state = readBoostState();
  const key = word.trim().toLowerCase();
  const old = state.reviews[key];
  if (!old) return state;
  const repetitions = knewIt ? old.repetitions + 1 : 0;
  const interval = knewIt ? [1, 3, 7, 14, 30][Math.min(repetitions - 1, 4)] : 0;
  state.reviews[key] = {
    ...old,
    repetitions,
    interval,
    dueAt: Date.now() + (knewIt ? interval * 86400000 : 10 * 60 * 1000),
  };
  writeBoostState(state);
  return state;
}

export function claimBoostFreeze(currentStreak: number) {
  const state = readBoostState();
  if (currentStreak < 7 || state.freezeCount >= 1 || currentStreak <= state.freezeClaimedAt) return state;
  const next = { ...state, freezeCount: state.freezeCount + 1, freezeClaimedAt: currentStreak };
  writeBoostState(next);
  return next;
}

export function consumeBoostFreezeIfNeeded(lastDay: string | undefined, today: string) {
  if (!lastDay || lastDay === today) return false;
  const todayDate = new Date(today + 'T00:00:00.000Z');
  const yesterdayDate = new Date(todayDate);
  yesterdayDate.setUTCDate(yesterdayDate.getUTCDate() - 1);
  const twoDaysAgoDate = new Date(todayDate);
  twoDaysAgoDate.setUTCDate(twoDaysAgoDate.getUTCDate() - 2);
  const yesterday = yesterdayDate.toISOString().slice(0, 10);
  const twoDaysAgo = twoDaysAgoDate.toISOString().slice(0, 10);
  if (lastDay === yesterday || lastDay !== twoDaysAgo) return false;
  const state = readBoostState();
  if (state.freezeCount < 1) return false;
  writeBoostState({ ...state, freezeCount: state.freezeCount - 1 });
  return true;
}

export function getDueBoostWords(words: BoostWord[]) {
  const state = readBoostState();
  const now = Date.now();
  return words.filter((word) => {
    const entry = state.reviews[word.word.trim().toLowerCase()];
    return Boolean(entry && entry.dueAt <= now);
  }).slice(0, 30);
}
