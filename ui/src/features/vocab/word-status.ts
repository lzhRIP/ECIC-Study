import type { CustomBook, VocabBook } from './types.ts';

export function normalizeWordStatus(raw: Record<string, unknown>): Record<string, true> {
  const flat: Record<string, true> = Object.create(null);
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
