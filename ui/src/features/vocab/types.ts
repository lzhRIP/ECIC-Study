export interface VocabWord {
  word: string;
  translation: string;
  en_def?: string;
  pos?: string;
  sentences?: string[];
  known?: boolean;
}

export interface VocabChapter {
  name: string;
  words: VocabWord[];
}

export interface VocabBook {
  id: number;
  title: string;
  desc: string;
  icon?: string;
  color?: string;
  chapters: VocabChapter[];
  words?: VocabWord[];
}

export interface CustomBook {
  id: string;
  title: string;
  cover?: string;
  words: VocabWord[];
  createdAt: number;
}

export type WrongType = 'meaning' | 'context';

export interface WrongWord extends VocabWord {
  type?: WrongType;
  wrongOption?: string;
  sentence?: string;
  options?: string[];
  correctOption?: number;
  selectedOption?: number;
  wrongTimestamp?: number;
  wrongCount?: number;
  wrongDate?: string;
}

export interface PracticeItem {
  word: string;
  sentence: string;
  translation?: string;
  en_def?: string;
  pos?: string;
  options: string[];
  correctOption: number;
  selectedOption: number;
  type: WrongType;
}

export interface StudyHistoryDay {
  learnedWords: VocabWord[];
  practiceItems: PracticeItem[];
}

export type StudyHistory = Record<string, StudyHistoryDay>;

export interface FlowSettings {
  flow1: boolean;
  flow2: boolean;
  flow3: boolean;
  fillMode: 1 | 2;
}

export interface Celebration {
  streakDays: number;
  totalDays: number;
  milestoneMsg: string;
  timestamp: number;
}

export interface CheckinRecords {
  [month: string]: number[];
}

export interface BookProgress {
  progress: number;
  learnedCount: number;
  totalWords: number;
  validWordSet: Set<string>;
}

export interface FillQuestion {
  word: string;
  sentence: string;
  translation: string;
  en_def: string;
}

export interface SelectionState {
  selectedChapters: number[];
  selectedWords: Record<string, boolean>;
}
