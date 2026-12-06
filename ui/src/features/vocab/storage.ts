export const vocabKeys = {
  checkinRecords: 'checkin_records',
  maxStreak: 'checkin_max_streak',
  celebration: 'checkin_celebration',
  knownWords: 'known_words',
  learnedWords: 'word_learned',
  totalLearned: 'total_learned_count',
  customBooks: 'customBooks',
  customWords: 'custom_words',
  flowSettings: 'studyFlowSettings',
  nickname: 'user_nickname',
  avatar: 'user_avatar',
  phone: 'user_phone',
  wechat: 'user_wechat',
  legacyCurrentBookId: 'current_book_id',
  currentBookTitle: 'currentBook',
  currentBookId: 'currentBookId',
  currentUnitIndex: 'currentUnitIdx',
  currentUnitName: 'currentUnitName',
  wrongWords: 'wrong_words',
  studyHistory: 'study_history',
  unitCompleted: 'unitCompleted',
  unitProgress: 'unitProgress',
} as const;

export const vocabPrefixes = {
  studyWords: 'studyWords_',
  bookSelection: 'bookSelection_',
  multiUnitDisplay: 'multiUnitDisplay_',
  legacySelectedUnit: 'selectedUnitIdx_',
  legacyQuizBreakpoint: 'quizBreakpoint_',
  legacyCustomKnown: 'customKnownWords_',
} as const;

type VocabPrefix = (typeof vocabPrefixes)[keyof typeof vocabPrefixes];
export type VocabKey = (typeof vocabKeys)[keyof typeof vocabKeys] | `${VocabPrefix}${string}`;

const exactKeys = new Set<string>(Object.values(vocabKeys));
const prefixes = Object.values(vocabPrefixes);

function isVocabKey(key: string): key is VocabKey {
  return exactKeys.has(key) || prefixes.some((prefix) => key.startsWith(prefix));
}

export type VocabStorageChange = [key: VocabKey, value: unknown];

export function createVocabStorage(adapter?: Storage) {
  const listeners = new Set<() => void>();
  let warned = false;

  function getStorage() {
    return adapter ?? (typeof window === 'undefined' ? undefined : window.localStorage);
  }

  function read<T>(key: VocabKey, fallback: T): T {
    try {
      const raw = getStorage()?.getItem(key);
      if (raw == null) return fallback;
      try {
        const parsed = JSON.parse(raw);
        return parsed == null || parsed === '' ? fallback : parsed as T;
      } catch {
        return raw as unknown as T;
      }
    } catch {
      return fallback;
    }
  }

  function readText(key: VocabKey): string {
    try {
      const raw = getStorage()?.getItem(key) ?? '';
      try {
        const parsed: unknown = JSON.parse(raw);
        if (typeof parsed === 'string') return parsed;
      } catch {
        // Older versions also stored plain text.
      }
      return raw;
    } catch {
      return '';
    }
  }

  function keys() {
    try {
      const storage = getStorage();
      if (!storage) return [];
      const keys: VocabKey[] = [];
      for (let index = 0; index < storage.length; index += 1) {
        const key = storage.key(index);
        if (key !== null && isVocabKey(key)) keys.push(key);
      }
      return keys;
    } catch {
      return [];
    }
  }

  function write(changes: VocabStorageChange[]): boolean {
    try {
      const storage = getStorage();
      if (!storage) return false;
      const pending = changes.map(([key, value]) => ({
        key,
        previous: storage.getItem(key),
        next: value === undefined ? null : JSON.stringify(value),
      })).filter(({ previous, next }) => previous !== next);
      const persist = (key: string, value: string | null) => {
        if (value === null) storage.removeItem(key);
        else storage.setItem(key, value);
      };
      let applied = 0;
      try {
        for (const { key, next } of pending) {
          persist(key, next);
          applied += 1;
        }
      } catch (error) {
        for (const { key, previous } of pending.slice(0, applied).reverse()) {
          persist(key, previous);
        }
        throw error;
      }
      if (!pending.length) return true;
    } catch (error) {
      if (!warned) {
        warned = true;
        console.warn('本地存储空间不足，最新数据可能没有保存。', error);
      }
      return false;
    }
    listeners.forEach((listener) => listener());
    return true;
  }

  function subscribe(listener: () => void) {
    const onStorage = (event: StorageEvent) => {
      if (event.storageArea === getStorage() && (event.key === null || isVocabKey(event.key))) listener();
    };
    listeners.add(listener);
    if (!adapter && typeof window !== 'undefined') window.addEventListener('storage', onStorage);
    return () => {
      listeners.delete(listener);
      if (!adapter && typeof window !== 'undefined') window.removeEventListener('storage', onStorage);
    };
  }

  function clear() {
    return write(keys().map((key) => [key, undefined]));
  }

  return { read, readText, keys, write, subscribe, clear };
}

export function readImageFile(file: File, maxWidth = 720, maxHeight = 720, quality = 0.8): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('图片读取失败'));
    reader.onload = () => {
      const source = String(reader.result || '');
      const image = new Image();
      image.onerror = () => reject(new Error('图片解析失败'));
      image.onload = () => {
        const ratio = Math.min(1, maxWidth / image.width, maxHeight / image.height);
        const width = Math.max(1, Math.round(image.width * ratio));
        const height = Math.max(1, Math.round(image.height * ratio));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext('2d');
        if (!context) {
          resolve(source);
          return;
        }
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, width, height);
        context.drawImage(image, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      image.src = source;
    };
    reader.readAsDataURL(file);
  });
}

export function formatDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return year + '-' + month + '-' + day;
}
