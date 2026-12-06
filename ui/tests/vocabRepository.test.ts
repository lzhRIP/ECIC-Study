import assert from 'node:assert/strict';
import test from 'node:test';
import { createVocabRepository } from '../src/features/vocab/store.ts';
import { formatDateKey, vocabKeys, vocabPrefixes } from '../src/features/vocab/storage.ts';
import type { VocabBook } from '../src/features/vocab/types.ts';

class MemoryStorage implements Storage {
  private entries = new Map<string, string>();

  get length(): number {
    return this.entries.size;
  }

  key(index: number): string | null {
    return Array.from(this.entries.keys())[index] ?? null;
  }

  getItem(key: string): string | null {
    return this.entries.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.entries.set(key, value);
  }

  removeItem(key: string): void {
    this.entries.delete(key);
  }

  clear(): void {
    this.entries.clear();
  }
}

const apple = { word: 'apple', translation: '苹果' };
const pear = { word: 'pear', translation: '梨' };
const book: VocabBook = {
  id: 3,
  title: '测试词书',
  desc: '',
  chapters: [{ name: 'Unit 1', words: [apple, pear] }, { name: 'Unit 2', words: [] }],
};
const selection = { selectedChapters: [0], selectedWords: { '0_0': true } };

test('reads selection labels as display text and accepts both legacy formats', () => {
  const storage = new MemoryStorage();
  const repo = createVocabRepository(storage);
  const key = 'multiUnitDisplay_3';
  assert.equal(repo.getMultiUnitDisplay(book.id), '');

  storage.setItem(key, JSON.stringify('Unit 1 · Unit 2'));
  assert.equal(repo.getMultiUnitDisplay(book.id), 'Unit 1 · Unit 2');

  storage.setItem(key, 'Unit 2 · Unit 3');
  assert.equal(repo.getMultiUnitDisplay(book.id), 'Unit 2 · Unit 3');
  storage.setItem(key, '001');
  assert.equal(repo.getMultiUnitDisplay(book.id), '001');

  repo.saveBookSelection(book, selection, [apple], 0, 'Unit 1', 'Unit 1 · Unit 3');
  assert.equal(repo.getMultiUnitDisplay(book.id), 'Unit 1 · Unit 3');
  assert.deepEqual(repo.getBookSelection(book.id), selection);
  assert.deepEqual(repo.getStudyWords(book.id), [apple]);
  assert.equal(repo.getCurrentBookState().id, '3');
});

test('reads and writes current book state and custom word lists', () => {
  const storage = new MemoryStorage();
  const repo = createVocabRepository(storage);
  storage.setItem('current_book_id', '12');
  assert.equal(repo.getCurrentBookState().id, '12');

  repo.setCurrentBookState('custom-1', '我的词书', 2, '第三组');
  assert.deepEqual(repo.getCurrentBookState(), { id: 'custom-1', title: '我的词书', unitIndex: 2, unitName: '第三组' });
  assert.equal(JSON.parse(storage.getItem('current_book_id')!), 'custom-1');
  assert.deepEqual(repo.getCustomWords(), []);
  storage.setItem('custom_words', JSON.stringify([apple]));
  assert.deepEqual(repo.getCustomWords(), [apple]);
  repo.saveCustomWords([pear]);
  assert.deepEqual(repo.getCustomWords(), [pear]);
});

test('records mastery, history and unit progress once per completed session', () => {
  const storage = new MemoryStorage();
  const repo = createVocabRepository(storage);
  const snapshots: number[] = [];
  const unsubscribe = repo.subscribeVocab(() => snapshots.push(repo.getUnitProgress()['3_0']));
  const today = formatDateKey(new Date());

  assert.equal(repo.recordCompletedSession([apple, apple], book, 0), true);
  assert.deepEqual(repo.getMasteredSet(), new Set(['apple']));
  assert.equal(repo.getUnitProgress()['3_0'], 1);
  assert.equal(repo.getUnitCompleted()[3]?.[0], undefined);
  assert.equal(repo.getStats().totalLearned, 1);
  assert.deepEqual(repo.getStudyHistory()[today].learnedWords.map(({ word }) => word), ['apple']);

  assert.equal(repo.recordCompletedSession([apple, pear], book, 0), true);
  assert.equal(repo.recordCompletedSession([apple, pear], book, 0), true);
  assert.equal(repo.getUnitProgress()['3_0'], 2);
  assert.equal(repo.getUnitCompleted()[3][0], true);
  assert.equal(repo.getStats().totalLearned, 2);
  assert.deepEqual(repo.getStudyHistory()[today].learnedWords.map(({ word }) => word), ['apple', 'pear']);
  assert.deepEqual(snapshots, [1, 2]);

  unsubscribe();
  assert.equal(repo.getStats().totalCheckin, 0);
  repo.leaveCompletedSession(book, 1, 'Unit 2');
  repo.leaveCompletedSession(book, 1, 'Unit 2');
  assert.equal(repo.getStats().totalCheckin, 1);
  assert.equal(repo.getStats().maxStreak, 1);
  assert.equal(repo.getCurrentBookState().unitIndex, 1);
  assert.equal(repo.consumeCelebration()?.totalDays, 1);
  assert.equal(repo.consumeCelebration(), null);
  assert.deepEqual(snapshots, [1, 2]);
});

test('rolls back session writes when storage fails and allows a retry', (t) => {
  const storage = new MemoryStorage();
  const repo = createVocabRepository(storage);
  const setItem = storage.setItem.bind(storage);
  t.mock.method(console, 'warn', () => {});
  const failure = t.mock.method(storage, 'setItem', (key: string, value: string) => {
    if (key === 'unitProgress') throw new Error('Storage full');
    setItem(key, value);
  });
  const listener = t.mock.fn();
  repo.subscribeVocab(listener);

  assert.equal(repo.recordCompletedSession([apple], book, 0), false);
  assert.equal(repo.getStats().totalLearned, 0);
  assert.deepEqual(repo.getStudyHistory(), {});
  assert.equal(listener.mock.callCount(), 0);

  failure.mock.restore();
  assert.equal(repo.recordCompletedSession([apple], book, 0), true);
  assert.equal(repo.getStats().totalLearned, 1);
  assert.equal(listener.mock.callCount(), 1);
});

test('clears every managed key and leaves unrelated storage intact', () => {
  const storage = new MemoryStorage();
  const repo = createVocabRepository(storage);
  const managed = [
    ...Object.values(vocabKeys),
    ...Object.values(vocabPrefixes).flatMap((prefix) => [prefix + '3', prefix + '12_0']),
  ];
  for (const key of managed) storage.setItem(key, 'seed');
  storage.setItem('unrelated', 'keep');
  storage.setItem('currentBookBackup', 'keep too');

  const listener = test.mock.fn();
  repo.subscribeVocab(listener);
  assert.equal(repo.clearAllVocabData(), true);
  assert.equal(storage.length, 2);
  for (const key of managed) assert.equal(storage.getItem(key), null, key);
  assert.equal(storage.getItem('unrelated'), 'keep');
  assert.equal(storage.getItem('currentBookBackup'), 'keep too');
  assert.equal(listener.mock.callCount(), 1);
});
