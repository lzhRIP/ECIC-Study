import type {
  BookProgress,
  Celebration,
  CustomBook,
  FlowSettings,
  PracticeItem,
  SelectionState,
  StudyHistory,
  StudyHistoryDay,
  VocabBook,
  VocabWord,
  WrongWord,
} from './types.ts';
import { createVocabStorage, formatDateKey, vocabKeys as keys, vocabPrefixes as prefixes } from './storage.ts';
import type { VocabKey, VocabStorageChange } from './storage.ts';
import { calcCheckinStats, getMilestoneMessage, isCheckedInToday, monthKey } from './checkin.ts';
import { collectBookWordTexts, exclusiveWordTexts, normalizeWordStatus } from './word-status.ts';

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

function ensureDay(history: StudyHistory, dateKey: string): StudyHistoryDay {
  if (!history[dateKey]) history[dateKey] = { learnedWords: [], practiceItems: [] };
  if (!Array.isArray(history[dateKey].learnedWords)) history[dateKey].learnedWords = [];
  if (!Array.isArray(history[dateKey].practiceItems)) history[dateKey].practiceItems = [];
  return history[dateKey];
}

function addToHistory(day: StudyHistoryDay, word: VocabWord) {
  if (!day.learnedWords.some((item) => item.word === word.word)) {
    day.learnedWords.push({
      word: word.word,
      translation: word.translation || '',
      en_def: word.en_def || '',
      pos: word.pos || '',
      sentences: word.sentences || [],
    });
  }
}

function currentBookChanges(bookId: number | string, title: string, unitIndex: number, unitName: string): VocabStorageChange[] {
  return [
    [keys.currentBookTitle, title],
    [keys.currentBookId, bookId],
    [keys.legacyCurrentBookId, bookId],
    [keys.currentUnitIndex, unitIndex],
    [keys.currentUnitName, unitName],
  ];
}

export function createVocabRepository(adapter?: Storage) {
  const storage = createVocabStorage(adapter);
  const { read, write } = storage;

  function readArray<T>(key: VocabKey): T[] {
    const value = read<T[]>(key, []);
    return Array.isArray(value) ? value : [];
  }

  function readMap<T>(key: VocabKey): Record<string, T> {
    const value = read<Record<string, T>>(key, {});
    return typeof value === 'object' && !Array.isArray(value) ? value : {};
  }

  function getLegacyKnownKeys() {
    return storage.keys().filter((key) => key.startsWith(prefixes.legacyCustomKnown)
      && /^\d+$/.test(key.slice(prefixes.legacyCustomKnown.length)));
  }

  function getKnownSet() {
    const known = new Set(Object.keys(normalizeWordStatus(readMap<unknown>(keys.knownWords))));
    getLegacyKnownKeys().forEach((key) => {
      readArray<string>(key).forEach((word) => {
        if (typeof word === 'string' && word) known.add(word);
      });
    });
    return known;
  }

  function getMasteredSet() {
    const mastered = getKnownSet();
    Object.keys(normalizeWordStatus(readMap<unknown>(keys.learnedWords))).forEach((word) => mastered.add(word));
    return mastered;
  }

  function getBookProgress(book: VocabBook | CustomBook): BookProgress {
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

  function getTotalLearned(masteredCount: number) {
    const count = Number(read(keys.totalLearned, 0));
    return count > 0 ? count : masteredCount;
  }

  function getFlowSettings(): FlowSettings {
    const saved = read<Partial<FlowSettings>>(keys.flowSettings, {});
    return {
      flow1: saved.flow1 !== false,
      flow2: saved.flow2 !== false,
      flow3: saved.flow3 !== false,
      fillMode: saved.fillMode === 1 ? 1 : 2,
    };
  }

  function saveFlowSettings(settings: Partial<FlowSettings>) {
    write([[keys.flowSettings, { ...getFlowSettings(), ...settings }]]);
  }

  const getCustomBooks = () => readArray<CustomBook>(keys.customBooks);
  const saveCustomBooks = (books: CustomBook[]) => write([[keys.customBooks, books]]);
  const getCustomWords = () => readArray<VocabWord>(keys.customWords);
  const saveCustomWords = (words: VocabWord[]) => write([[keys.customWords, words]]);
  const getWrongWords = () => readArray<WrongWord>(keys.wrongWords);
  const saveWrongWords = (words: WrongWord[]) => write([[keys.wrongWords, words]]);
  const getStudyHistory = () => readMap<StudyHistoryDay>(keys.studyHistory);

  function recordWrongWord(word: WrongWord, type: 'meaning' | 'context') {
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

  function recordPracticeItem(item: PracticeItem) {
    const history = getStudyHistory();
    const day = ensureDay(history, formatDateKey(new Date()));
    const exists = day.practiceItems.some(
      (entry) => entry.word === item.word && entry.sentence === item.sentence && entry.type === item.type,
    );
    if (!exists) {
      day.practiceItems.push(item);
      write([[keys.studyHistory, history]]);
    }
  }

  function markWordKnown(word: VocabWord) {
    if (!word?.word) return false;
    const known = normalizeWordStatus(readMap<unknown>(keys.knownWords));
    const mastered = getMasteredSet();
    const history = getStudyHistory();
    addToHistory(ensureDay(history, formatDateKey(new Date())), word);
    known[word.word] = true;
    const changes: VocabStorageChange[] = [[keys.knownWords, known], [keys.studyHistory, history]];
    if (!mastered.has(word.word)) changes.push([keys.totalLearned, getTotalLearned(mastered.size) + 1]);
    return write(changes);
  }

  const getUnitCompleted = () => readMap<Record<string, boolean>>(keys.unitCompleted);
  const getUnitProgress = () => readMap<number>(keys.unitProgress);

  function recordCompletedSession(words: VocabWord[], book: VocabBook | CustomBook | null, unitIndex: number) {
    const learned = normalizeWordStatus(readMap<unknown>(keys.learnedWords));
    const mastered = getMasteredSet();
    const previousCount = mastered.size;
    const history = getStudyHistory();
    const dateKey = formatDateKey(new Date());
    const changes: VocabStorageChange[] = [];

    let day: StudyHistoryDay | undefined;
    for (const word of words) {
      if (!word?.word) continue;
      learned[word.word] = true;
      mastered.add(word.word);
      day ??= ensureDay(history, dateKey);
      addToHistory(day, word);
    }
    if (day) changes.push([keys.learnedWords, learned], [keys.studyHistory, history]);
    const added = mastered.size - previousCount;
    if (added) changes.push([keys.totalLearned, getTotalLearned(previousCount) + added]);

    if (book && 'chapters' in book) {
      const chapter = book.chapters[unitIndex];
      if (chapter) {
        const masteredCount = chapter.words.filter((word) => mastered.has(word.word)).length;
        const progress = getUnitProgress();
        progress[book.id + '_' + unitIndex] = masteredCount;
        changes.push([keys.unitProgress, progress]);
        if (masteredCount >= chapter.words.length) {
          const completed = getUnitCompleted();
          completed[book.id] = { ...completed[book.id], [unitIndex]: true };
          changes.push([keys.unitCompleted, completed]);
        }
      }
    }
    return write(changes);
  }

  const getCheckinRecords = () => readMap<number[]>(keys.checkinRecords);

  function getStats() {
    const records = getCheckinRecords();
    const checkin = calcCheckinStats(records);
    return {
      totalLearned: getTotalLearned(getMasteredSet().size),
      totalCheckin: checkin.totalDays,
      streakDays: checkin.streakDays,
      maxStreak: Math.max(Number(read(keys.maxStreak, 0)) || 0, checkin.streakDays),
      knownCount: getKnownSet().size,
      wrongCount: getWrongWords().length,
      records,
    };
  }

  function leaveCompletedSession(book: VocabBook | CustomBook | null, unitIndex: number, unitName: string) {
    const changes = book ? currentBookChanges(book.id, book.title, unitIndex, unitName) : [];
    const now = new Date();
    const records = getCheckinRecords();
    if (!isCheckedInToday(records, now)) {
      const month = monthKey(now);
      if (!Array.isArray(records[month])) records[month] = [];
      records[month].push(now.getDate());
      const stats = calcCheckinStats(records, now);
      const celebration: Celebration = {
        streakDays: stats.streakDays,
        totalDays: stats.totalDays,
        milestoneMsg: getMilestoneMessage(stats.streakDays),
        timestamp: now.getTime(),
      };
      changes.push(
        [keys.checkinRecords, records],
        [keys.maxStreak, Math.max(Number(read(keys.maxStreak, 0)) || 0, stats.streakDays)],
        [keys.celebration, celebration],
      );
    }
    return write(changes);
  }

  function consumeCelebration(): Celebration | null {
    const value = read<Celebration | null>(keys.celebration, null);
    if (!value || !write([[keys.celebration, undefined]])) return null;
    if (!value.timestamp || Date.now() - value.timestamp > 30 * 1000) return null;
    return value;
  }

  function getProfile() {
    return {
      nickname: read<string>(keys.nickname, ''),
      avatar: read<string>(keys.avatar, ''),
      phone: read<string>(keys.phone, ''),
      wechat: read<string>(keys.wechat, ''),
    };
  }

  function saveProfile(patch: Partial<ReturnType<typeof getProfile>>) {
    const changes: VocabStorageChange[] = [];
    if (patch.nickname !== undefined) changes.push([keys.nickname, patch.nickname]);
    if (patch.avatar !== undefined) changes.push([keys.avatar, patch.avatar]);
    if (patch.phone !== undefined) changes.push([keys.phone, patch.phone]);
    if (patch.wechat !== undefined) changes.push([keys.wechat, patch.wechat]);
    write(changes);
  }

  function getCurrentBookState() {
    return {
      title: read<string>(keys.currentBookTitle, ''),
      id: String(read<string>(keys.currentBookId, '') || read<string>(keys.legacyCurrentBookId, '') || ''),
      unitIndex: Number(read(keys.currentUnitIndex, 0)) || 0,
      unitName: read<string>(keys.currentUnitName, ''),
    };
  }

  function setCurrentBookState(bookId: number | string, title: string, unitIndex: number, unitName: string) {
    return write(currentBookChanges(bookId, title, unitIndex, unitName));
  }

  function getBookSelection(bookId: number): SelectionState {
    return read<SelectionState>(`${prefixes.bookSelection}${bookId}`, { selectedChapters: [], selectedWords: {} });
  }

  function saveBookSelection(book: VocabBook, selection: SelectionState, words: VocabWord[], unitIndex: number, unitName: string, displayName: string) {
    return write([
      [`${prefixes.bookSelection}${book.id}`, selection],
      [`${prefixes.studyWords}${book.id}`, words],
      [`${prefixes.multiUnitDisplay}${book.id}`, displayName],
      ...currentBookChanges(book.id, book.title, unitIndex, unitName),
    ]);
  }

  function clearKnownWords(words: string[]) {
    const known = getKnownSet();
    let removed = 0;
    for (const word of words) {
      if (known.delete(word)) removed += 1;
    }
    if (!removed) return 0;
    const knownWords = Object.fromEntries(Array.from(known, (word) => [word, true]));
    const changes: VocabStorageChange[] = [[keys.knownWords, knownWords]];
    getLegacyKnownKeys().forEach((key) => changes.push([key, undefined]));
    return write(changes) ? removed : 0;
  }

  function clearBookProgress(book: VocabBook | CustomBook, allBooks: Array<VocabBook | CustomBook>) {
    const learned = normalizeWordStatus(readMap<unknown>(keys.learnedWords));
    exclusiveWordTexts(book, allBooks).forEach((word) => delete learned[word]);
    const changes: VocabStorageChange[] = [[keys.learnedWords, learned]];

    if (typeof book.id === 'number') {
      const completed = getUnitCompleted();
      delete completed[book.id];
      const progress = getUnitProgress();
      const unitPrefix = book.id + '_';
      Object.keys(progress).forEach((key) => {
        if (key.startsWith(unitPrefix)) delete progress[key];
      });
      changes.push([keys.unitCompleted, completed], [keys.unitProgress, progress]);
      storage.keys().forEach((key) => {
        if (key.startsWith(prefixes.legacyQuizBreakpoint + unitPrefix)) changes.push([key, undefined]);
      });
    }
    write(changes);
  }

  return {
    subscribeVocab: storage.subscribe,
    clearAllVocabData: storage.clear,
    clearBookProgress,
    clearKnownWords,
    consumeCelebration,
    getBookProgress,
    getBookSelection,
    getCheckinRecords,
    getCurrentBookState,
    getCustomBooks,
    getCustomWords,
    getFlowSettings,
    getKnownSet,
    getMasteredSet,
    getMultiUnitDisplay: (bookId: number) => storage.readText(`${prefixes.multiUnitDisplay}${bookId}`),
    getProfile,
    getStats,
    getStudyHistory,
    getStudyWords: (bookId: number) => readArray<VocabWord>(`${prefixes.studyWords}${bookId}`),
    getUnitCompleted,
    getUnitProgress,
    getWrongWords,
    leaveCompletedSession,
    markWordKnown,
    recordCompletedSession,
    recordPracticeItem,
    recordWrongWord,
    saveBookSelection,
    saveCustomBooks,
    saveCustomWords,
    saveFlowSettings,
    saveProfile,
    saveWrongWords,
    setCurrentBookState,
  };
}

export const {
  subscribeVocab,
  clearAllVocabData,
  clearBookProgress,
  clearKnownWords,
  consumeCelebration,
  getBookProgress,
  getBookSelection,
  getCheckinRecords,
  getCurrentBookState,
  getCustomBooks,
  getCustomWords,
  getFlowSettings,
  getKnownSet,
  getMasteredSet,
  getMultiUnitDisplay,
  getProfile,
  getStats,
  getStudyHistory,
  getStudyWords,
  getWrongWords,
  leaveCompletedSession,
  markWordKnown,
  recordCompletedSession,
  recordPracticeItem,
  recordWrongWord,
  saveBookSelection,
  saveCustomBooks,
  saveCustomWords,
  saveFlowSettings,
  saveProfile,
  saveWrongWords,
  setCurrentBookState,
} = createVocabRepository();
