import type { VocabBook } from './types';

let cache: VocabBook[] | null = null;
let pending: Promise<VocabBook[]> | null = null;

export function getCachedWordBooks(): VocabBook[] {
  return cache || [];
}

export function loadWordBooks(): Promise<VocabBook[]> {
  if (cache) return Promise.resolve(cache);
  if (pending) return pending;
  const url = import.meta.env.BASE_URL + 'vocab/word-books.json';
  pending = fetch(url, { cache: 'force-cache' })
    .then((response) => {
      if (!response.ok) throw new Error('词书加载失败');
      return response.json() as Promise<VocabBook[]>;
    })
    .then((books) => {
      cache = Array.isArray(books) ? books : [];
      return cache;
    })
    .finally(() => {
      pending = null;
    });
  return pending;
}
