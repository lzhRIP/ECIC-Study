import type {
  BookProgress,
  Celebration,
  CustomBook,
  FlowSettings,
  PracticeItem,
  StudyHistory,
  StudyHistoryDay,
  VocabBook,
  VocabWord,
  WrongWord,
} from './types';
import { formatDateKey, safeGet, safeRemove, safeSet } from './storage';
import { calcCheckinStats, getCheckinRecords, getMaxStreak } from './checkin';
import {
  collectBookWordTexts,
  exclusiveWordTexts,
  getMasteredSet,
  getKnownSet,
  markKnown,
  markLearned,
  removeKnown,
  removeLearned,
} from './word-status';

const listeners = new Set<() => void>();

export function subscribeVocab(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function bumpVocab() {
  listeners.forEach((listener) => listener());
}

export function getAllBookWords(book: VocabBook | CustomBook): VocabWord[] {
  const seen = new Set<string>();
  const words: VocabWord[] = [];
  const add = (word: VocabWord) => {
    if (!word || !word.word || seen.has(word.word)) return;
    seen.add(word.word);
    words.push(word);
  };
  if ('chapters' in book && Array.isArray(book.chapters)) {
    book.chapters.forEach((chapter) => (chapter.words || []).forEach(add));
  }
  if ('words' in book && Array.isArray(book.words)) {
    book.words.forEach(add);
  }
  return words;
}

export function getBookProgress(book: VocabBook | CustomBook): BookProgress {
  const totalSet = collectBookWordTexts(book);
  const mastered = getMasteredSet();
  const validWordSet = new Set(Array.from(mastered).filter((word) => totalSet.has(word)));
  const totalWords = totalSet.size;
  return {
    progress: totalWords ? Math.round((validWordSet.size / totalWords) * 100) : 0,
    learnedCount: validWordSet.size,
    totalWords,
    validWordSet,
  };
}

export function getBookProgressById(bookId: number | string, books: VocabBook[], customBooks?: CustomBook[]): BookProgress {
  const numeric = Number(bookId);
  const book = books.find((item) => item.id === numeric);
  if (book) return getBookProgress(book);
  const custom = (customBooks || []).find((item) => item.id === String(bookId));
  if (custom) return getBookProgress(custom);
  return { progress: 0, learnedCount: 0, totalWords: 0, validWordSet: new Set<string>() };
}

export function addTotalLearned(count: number) {
  const current = safeGet<number>('total_learned_count', 0);
  safeSet('total_learned_count', (Number(current) || 0) + count);
  bumpVocab();
}

export function getTotalLearned(): number {
  const count = Number(safeGet<number>('total_learned_count', 0)) || 0;
  if (count > 0) return count;
  const mastered = getMasteredSet();
  if (mastered.size > 0) {
    safeSet('total_learned_count', mastered.size);
    return mastered.size;
  }
  return 0;
}

export function getFlowSettings(): FlowSettings {
  const saved = safeGet<Partial<FlowSettings>>('studyFlowSettings', {});
  return {
    flow1: saved.flow1 !== false,
    flow2: saved.flow2 !== false,
    flow3: saved.flow3 !== false,
    fillMode: saved.fillMode === 1 ? 1 : 2,
  };
}

export function saveFlowSettings(settings: Partial<FlowSettings>) {
  safeSet('studyFlowSettings', { ...getFlowSettings(), ...settings });
  bumpVocab();
}

export function getCustomBooks(): CustomBook[] {
  const value = safeGet<CustomBook[]>('customBooks', []);
  return Array.isArray(value) ? value : [];
}

export function saveCustomBooks(books: CustomBook[]) {
  safeSet('customBooks', books);
  bumpVocab();
}

export function getWrongWords(): WrongWord[] {
  const value = safeGet<WrongWord[]>('wrong_words', []);
  return Array.isArray(value) ? value : [];
}

export function saveWrongWords(words: WrongWord[]) {
  safeSet('wrong_words', words);
  bumpVocab();
}

export function recordWrongWord(word: WrongWord, type: 'meaning' | 'context') {
  const list = getWrongWords();
  const existing = list.find((item) => item.word === word.word && (item.type || 'meaning') === type);
  if (existing) {
    existing.wrongCount = (existing.wrongCount || 1) + 1;
    existing.wrongTimestamp = Date.now();
    existing.wrongDate = new Date().toLocaleDateString();
    if (word.sentence) existing.sentence = word.sentence;
    if (word.options) existing.options = word.options;
    if (word.correctOption !== undefined) existing.correctOption = word.correctOption;
    if (word.selectedOption !== undefined) existing.selectedOption = word.selectedOption;
    if (word.wrongOption) existing.wrongOption = word.wrongOption;
  } else {
    list.push({
      ...word,
      type,
      wrongDate: new Date().toLocaleDateString(),
      wrongTimestamp: Date.now(),
      wrongCount: 1,
    });
  }
  saveWrongWords(list);
}

export function getStudyHistory(): StudyHistory {
  const value = safeGet<StudyHistory>('study_history', {});
  return value && typeof value === 'object' ? value : {};
}

export function saveStudyHistory(history: StudyHistory) {
  safeSet('study_history', history);
}

function ensureDay(history: StudyHistory, dateKey: string): StudyHistoryDay {
  if (!history[dateKey]) history[dateKey] = { learnedWords: [], practiceItems: [] };
  if (!Array.isArray(history[dateKey].learnedWords)) history[dateKey].learnedWords = [];
  if (!Array.isArray(history[dateKey].practiceItems)) history[dateKey].practiceItems = [];
  return history[dateKey];
}

export function recordLearnedWord(word: VocabWord) {
  if (!word || !word.word) return;
  const history = getStudyHistory();
  const day = ensureDay(history, formatDateKey(new Date()));
  if (!day.learnedWords.some((item) => item.word === word.word)) {
    day.learnedWords.push({
      word: word.word,
      translation: word.translation || '',
      en_def: word.en_def || '',
      pos: word.pos || '',
      sentences: word.sentences || [],
    });
    saveStudyHistory(history);
  }
}

export function recordPracticeItem(item: PracticeItem) {
  const history = getStudyHistory();
  const day = ensureDay(history, formatDateKey(new Date()));
  const exists = day.practiceItems.some(
    (entry) => entry.word === item.word && entry.sentence === item.sentence && entry.type === item.type,
  );
  if (!exists) {
    day.practiceItems.push(item);
    saveStudyHistory(history);
  }
}

export function markWordKnown(word: VocabWord) {
  if (!word || !word.word) return false;
  const isNew = markKnown(word.word);
  recordLearnedWord(word);
  if (isNew) addTotalLearned(1);
  bumpVocab();
  return isNew;
}

export function markWordsLearned(words: VocabWord[]) {
  let added = 0;
  words.forEach((word) => {
    if (!word || !word.word) return;
    if (markLearned(word.word)) added += 1;
    recordLearnedWord(word);
  });
  if (added > 0) addTotalLearned(added);
  bumpVocab();
  return added;
}

export function getStats() {
  const records = getCheckinRecords();
  const checkin = calcCheckinStats(records);
  const streak = getMaxStreak(records);
  return {
    totalLearned: getTotalLearned(),
    totalCheckin: checkin.totalDays,
    streakDays: streak.streakDays,
    maxStreak: streak.maxStreak,
    knownCount: getKnownSet().size,
    wrongCount: getWrongWords().length,
    records,
  };
}

export function getProfile(): { nickname: string; avatar: string; phone: string; wechat: string } {
  return {
    nickname: safeGet<string>('user_nickname', '') || '',
    avatar: safeGet<string>('user_avatar', '') || '',
    phone: safeGet<string>('user_phone', '') || '',
    wechat: safeGet<string>('user_wechat', '') || '',
  };
}

export function saveProfile(patch: Partial<{ nickname: string; avatar: string; phone: string; wechat: string }>) {
  if (patch.nickname !== undefined) safeSet('user_nickname', patch.nickname);
  if (patch.avatar !== undefined) safeSet('user_avatar', patch.avatar);
  if (patch.phone !== undefined) safeSet('user_phone', patch.phone);
  if (patch.wechat !== undefined) safeSet('user_wechat', patch.wechat);
  bumpVocab();
}

export function saveCelebration(celebration: Celebration) {
  safeSet('checkin_celebration', celebration);
}

export function getUnitCompleted(): Record<string, Record<string, boolean>> {
  return safeGet<Record<string, Record<string, boolean>>>('unitCompleted', {});
}

export function markUnitCompleted(bookId: number, unitIndex: number) {
  const completed = getUnitCompleted();
  if (!completed[bookId]) completed[bookId] = {};
  completed[bookId][unitIndex] = true;
  safeSet('unitCompleted', completed);
}

export function getUnitProgress(): Record<string, number> {
  return safeGet<Record<string, number>>('unitProgress', {});
}

export function setUnitProgress(bookId: number, unitIndex: number, count: number) {
  const progress = getUnitProgress();
  progress[bookId + '_' + unitIndex] = count;
  safeSet('unitProgress', progress);
}

export function readCurrentBookId(): string {
  return String(safeGet<string>('currentBookId', '') || safeGet<string>('current_book_id', '') || '');
}

export function clearKnownWords(words: string[]) {
  const removed = removeKnown(words);
  bumpVocab();
  return removed;
}

export function clearBookProgress(book: VocabBook | CustomBook, allBooks: Array<VocabBook | CustomBook>) {
  if ('id' in book && typeof book.id === 'number') {
    const numeric = book.id;
    const completed = getUnitCompleted();
    delete completed[numeric];
    safeSet('unitCompleted', completed);
    const progress = getUnitProgress();
    Object.keys(progress).forEach((key) => {
      if (key.startsWith(String(numeric) + '_')) delete progress[key];
    });
    safeSet('unitProgress', progress);
    if (typeof window !== 'undefined') {
      Object.keys(localStorage).forEach((key) => {
        if (key.startsWith('quizBreakpoint_' + numeric + '_')) safeRemove(key);
      });
    }
  }
  removeLearned(exclusiveWordTexts(book, allBooks));
  bumpVocab();
}

const VOCAB_KEYS = [
  'checkin_records',
  'checkin_max_streak',
  'checkin_celebration',
  'known_words',
  'word_learned',
  'total_learned_count',
  'customBooks',
  'custom_words',
  'studyFlowSettings',
  'user_nickname',
  'user_avatar',
  'user_phone',
  'user_wechat',
  'current_book_id',
  'currentBook',
  'currentBookId',
  'currentUnitIdx',
  'currentUnitName',
  'wrong_words',
  'study_history',
  'unitCompleted',
  'unitProgress',
];

export function clearAllVocabData() {
  if (typeof window === 'undefined') return;
  const dynamicPrefixes = [
    'studyWords_',
    'bookSelection_',
    'multiUnitDisplay_',
    'selectedUnitIdx_',
    'quizBreakpoint_',
    'customKnownWords_',
  ];
  Object.keys(localStorage).forEach((key) => {
    if (VOCAB_KEYS.includes(key) || dynamicPrefixes.some((prefix) => key.startsWith(prefix))) {
      safeRemove(key);
    }
  });
  bumpVocab();
}

export function getCurrentBookState() {
  return {
    title: safeGet<string>('currentBook', '') || '',
    id: readCurrentBookId(),
    unitIndex: Number(safeGet<number>('currentUnitIdx', 0)) || 0,
    unitName: safeGet<string>('currentUnitName', '') || '',
  };
}

export function setCurrentBookState(bookId: number | string, title: string, unitIndex: number, unitName: string) {
  safeSet('currentBook', title);
  safeSet('currentBookId', bookId);
  safeSet('current_book_id', bookId);
  safeSet('currentUnitIdx', unitIndex);
  safeSet('currentUnitName', unitName);
  bumpVocab();
}

export { getCheckinRecords };
