import type { CustomBook, VocabBook } from './types';
import { safeGet, safeRemove, safeSet } from './storage';

const KNOWN_KEY = 'known_words';
const LEARNED_KEY = 'word_learned';

function readFlat(key: string): Record<string, true> {
  const raw = safeGet<Record<string, unknown>>(key, {});
  const flat: Record<string, true> = {};
  if (!raw || typeof raw !== 'object') return flat;
  Object.keys(raw).forEach((item) => {
    const value = raw[item];
    if (Array.isArray(value)) {
      value.forEach((word) => {
        if (typeof word === 'string' && word) flat[word] = true;
      });
      return;
    }
    if (value && typeof value === 'object') {
      Object.keys(value).forEach((word) => {
        if (word) flat[word] = true;
      });
      return;
    }
    if (value) flat[item] = true;
  });
  return flat;
}

function writeFlat(key: string, value: Record<string, true>) {
  safeSet(key, value);
}

export function migrateLegacy() {
  writeFlat(KNOWN_KEY, readFlat(KNOWN_KEY));
  writeFlat(LEARNED_KEY, readFlat(LEARNED_KEY));
  if (typeof window === 'undefined') return;
  try {
    const legacyKeys = Object.keys(localStorage).filter((key) => /^customKnownWords_\d+$/.test(key));
    if (!legacyKeys.length) return;
    const known = readFlat(KNOWN_KEY);
    legacyKeys.forEach((key) => {
      const words = safeGet<string[]>(key, []);
      if (Array.isArray(words)) words.forEach((word) => { if (word) known[word] = true; });
      safeRemove(key);
    });
    writeFlat(KNOWN_KEY, known);
  } catch {
    // 存储不可用时忽略迁移
  }
}

export function getKnownSet(): Set<string> {
  return new Set(Object.keys(readFlat(KNOWN_KEY)));
}

export function getLearnedSet(): Set<string> {
  return new Set(Object.keys(readFlat(LEARNED_KEY)));
}

export function getMasteredSet(): Set<string> {
  const set = getKnownSet();
  getLearnedSet().forEach((word) => set.add(word));
  return set;
}

export function markKnown(word: string): boolean {
  if (!word) return false;
  const flat = readFlat(KNOWN_KEY);
  if (flat[word]) return false;
  flat[word] = true;
  writeFlat(KNOWN_KEY, flat);
  return true;
}

export function markLearned(word: string): boolean {
  if (!word) return false;
  const flat = readFlat(LEARNED_KEY);
  if (flat[word]) return false;
  flat[word] = true;
  writeFlat(LEARNED_KEY, flat);
  return true;
}

export function removeKnown(words: string[]): number {
  const flat = readFlat(KNOWN_KEY);
  let removed = 0;
  words.forEach((word) => {
    if (flat[word]) {
      delete flat[word];
      removed += 1;
    }
  });
  if (removed) writeFlat(KNOWN_KEY, flat);
  return removed;
}

export function removeLearned(words: string[]): number {
  const flat = readFlat(LEARNED_KEY);
  let removed = 0;
  words.forEach((word) => {
    if (flat[word]) {
      delete flat[word];
      removed += 1;
    }
  });
  if (removed) writeFlat(LEARNED_KEY, flat);
  return removed;
}

export function collectBookWordTexts(book: VocabBook | CustomBook): Set<string> {
  const set = new Set<string>();
  if ('words' in book && Array.isArray(book.words)) {
    book.words.forEach((item) => { if (item.word) set.add(item.word); });
  }
  if ('chapters' in book && Array.isArray(book.chapters)) {
    book.chapters.forEach((chapter) => {
      (chapter.words || []).forEach((item) => { if (item.word) set.add(item.word); });
    });
  }
  return set;
}

export function exclusiveWordTexts(target: VocabBook | CustomBook, allBooks: Array<VocabBook | CustomBook>): string[] {
  const targetWords = collectBookWordTexts(target);
  const others = new Set<string>();
  allBooks.forEach((book) => {
    if (book === target) return;
    collectBookWordTexts(book).forEach((word) => others.add(word));
  });
  return Array.from(targetWords).filter((word) => !others.has(word));
}
