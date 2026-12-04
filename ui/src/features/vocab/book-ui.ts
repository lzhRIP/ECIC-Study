import type { CustomBook, VocabBook } from './types';

const STYLES: Record<number, { accent: string; tint: string; letter: string }> = {
  5: { accent: '#8f8470', tint: '#eeeae4', letter: 'VB' },
  6: { accent: '#8e8370', tint: '#f1ede6', letter: 'GBV' },
  7: { accent: '#938876', tint: '#eeeae4', letter: 'BVS' },
  8: { accent: '#85789b', tint: '#ede9f1', letter: 'IVS' },
  9: { accent: '#988d7b', tint: '#f1ede7', letter: 'AVS' },
  10: { accent: '#6f8c96', tint: '#e6eef0', letter: 'AWP' },
};

export function getBookStyle(book: VocabBook | CustomBook) {
  if (typeof book.id === 'number' && STYLES[book.id]) return STYLES[book.id];
  return { accent: '#8f8470', tint: '#eeece7', letter: book.title.slice(0, 2).toUpperCase() };
}

export function getBookEnglishTitle(title: string) {
  return title.replace(/[\u4e00-\u9fa5]+/g, '').trim() || title;
}

export function getChapterWordCount(chapter: { words?: unknown[] }) {
  return chapter.words ? chapter.words.length : 0;
}
