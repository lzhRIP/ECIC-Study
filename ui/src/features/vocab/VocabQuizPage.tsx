import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, RotateCcw } from 'lucide-react';
import type {
  CustomBook,
  FillQuestion,
  VocabBook,
  VocabWord,
  WrongWord,
} from './types';
import { loadWordBooks } from './book-loader';
import {
  getAllBookWords,
  getCustomBooks,
  getUnitCompleted,
  markUnitCompleted,
  markWordKnown,
  markWordsLearned,
  recordPracticeItem,
  recordWrongWord,
  saveCelebration,
  setCurrentBookState,
  setUnitProgress,
} from './store';
import { getFlowSettings } from './store';
import { getMasteredSet } from './word-status';
import { calcCheckinStats, getMaxStreak, getMilestoneMessage, markTodayChecked } from './checkin';
import { safeGet } from './storage';
import { Modal, Panel, Spinner } from './components';
import { useToast } from '@/components/ui/toast-context';

const FALLBACK_TRANSLATIONS = ['认知', '理解', '记忆', '学习', '掌握', '复习', '思考', '分析', '应用'];
const FALLBACK_WORDS = ['apple', 'river', 'light', 'moment', 'future', 'silence', 'journey', 'wonder'];

interface DoneInfo {
  words: number;
  correct: number;
  wrong: number;
  nextUnitIndex: number | null;
  nextUnitName: string;
}

function shuffle<T>(items: T[]): T[] {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1));
    [copy[index], copy[swap]] = [copy[swap], copy[index]];
  }
  return copy;
}

function dedupeWords(words: VocabWord[]): VocabWord[] {
  const seen = new Set<string>();
  return words.filter((word) => {
    if (!word || !word.word || seen.has(word.word)) return false;
    seen.add(word.word);
    return true;
  });
}

function uniqueStrings(items: string[]): string[] {
  return Array.from(new Set(items.filter(Boolean)));
}

export function VocabQuizPage() {
  const params = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { toast } = useToast();
  const bookId = String(params.bookId || '');
  const unitIndex = Math.max(0, Number(params.unitIndex || 0) || 0);
  const source = searchParams.get('source') || '';
  const customMode = searchParams.get('mode') === 'custom' || bookId.startsWith('custom');

  const initializedRef = useRef(false);
  const finishedRef = useRef(false);
  const activeBookRef = useRef<VocabBook | CustomBook | null>(null);
  const poolRef = useRef<VocabWord[]>([]);
  const [activeBook, setActiveBook] = useState<VocabBook | CustomBook | null>(null);
  const [unitName, setUnitName] = useState('');
  const [sourceWords, setSourceWords] = useState<VocabWord[]>([]);
  const [sessionWords, setSessionWords] = useState<VocabWord[]>([]);
  const [quizWords, setQuizWords] = useState<VocabWord[]>([]);
  const [fillQuestions, setFillQuestions] = useState<FillQuestion[]>([]);
  const [wrongQuiz, setWrongQuiz] = useState<WrongWord[]>([]);
  const [wrongFill, setWrongFill] = useState<WrongWord[]>([]);
  const [step, setStep] = useState(1);
  const [idx, setIdx] = useState(0);
  const [options, setOptions] = useState<string[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [answered, setAnswered] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [revealed, setRevealed] = useState(false);
  const [showKnowConfirm, setShowKnowConfirm] = useState(false);
  const [reviewRound, setReviewRound] = useState(0);
  const [fillReviewRound, setFillReviewRound] = useState(0);
  const [correctCount, setCorrectCount] = useState(0);
  const [wrongCount, setWrongCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [emptyReason, setEmptyReason] = useState<'none' | 'mastered' | null>(null);
  const [done, setDone] = useState<DoneInfo>({ words: 0, correct: 0, wrong: 0, nextUnitIndex: null, nextUnitName: '' });

  const makeMeaningOptions = (word: VocabWord, pool: VocabWord[]) => {
    const correct = word.translation;
    const translations = uniqueStrings(
      shuffle(pool)
        .filter((item) => item.word !== word.word && item.translation && item.translation !== correct)
        .map((item) => item.translation),
    ).slice(0, 3);
    while (translations.length < 3) {
      const fallback = FALLBACK_TRANSLATIONS.find(
        (item) => item !== correct && !translations.includes(item),
      );
      if (!fallback) break;
      translations.push(fallback);
    }
    return shuffle([correct, ...translations]);
  };

  const makeReviewOptions = (word: WrongWord, pool: VocabWord[]) => {
    const correct = word.translation;
    const distractors: string[] = [];
    if (word.wrongOption && word.wrongOption !== correct) distractors.push(word.wrongOption);
    shuffle(pool).forEach((item) => {
      if (distractors.length >= 3) return;
      if (item.translation && item.translation !== correct && !distractors.includes(item.translation)) {
        distractors.push(item.translation);
      }
    });
    while (distractors.length < 3) {
      const fallback = FALLBACK_TRANSLATIONS.find(
        (item) => item !== correct && !distractors.includes(item),
      );
      if (!fallback) break;
      distractors.push(fallback);
    }
    return shuffle([correct, ...distractors]);
  };

  const makeFillOptions = (question: FillQuestion, pool: VocabWord[]) => {
    const distractors: string[] = [];
    shuffle(pool).forEach((item) => {
      if (distractors.length >= 3) return;
      if (item.word && item.word !== question.word && !distractors.includes(item.word)) {
        distractors.push(item.word);
      }
    });
    while (distractors.length < 3) {
      const fallback = FALLBACK_WORDS.find(
        (item) => item !== question.word && !distractors.includes(item),
      );
      if (!fallback) break;
      distractors.push(fallback);
    }
    return shuffle([question.word, ...distractors]);
  };

  const beginStudy = (words: VocabWord[]) => {
    setSessionWords(shuffle(words));
    setIdx(0);
    setStep(1);
    setRevealed(false);
    setSelected(null);
    setAnswered(false);
    setFeedback('');
    setCorrectCount(0);
    setWrongCount(0);
  };

  const beginQuiz = (words: VocabWord[]) => {
    if (!words.length) {
      beginFillOrFinish(words);
      return;
    }
    const shuffled = shuffle(words);
    const first = shuffled[0];
    setQuizWords(shuffled);
    setWrongQuiz([]);
    setReviewRound(0);
    setIdx(0);
    setOptions(makeMeaningOptions(first, poolRef.current));
    setSelected(null);
    setAnswered(false);
    setFeedback('');
    setCorrectCount(0);
    setWrongCount(0);
    setStep(2);
  };

  const beginFill = (words: VocabWord[]) => {
    const settings = getFlowSettings();
    const questions: FillQuestion[] = [];
    words.forEach((word) => {
      if (!word.sentences || !word.sentences.length) return;
      if (settings.fillMode === 1) {
        const sentence = word.sentences[Math.floor(Math.random() * word.sentences.length)];
        questions.push({ word: word.word, sentence, translation: word.translation, en_def: word.en_def || '' });
      } else {
        word.sentences.forEach((sentence) => {
          questions.push({ word: word.word, sentence, translation: word.translation, en_def: word.en_def || '' });
        });
      }
    });
    if (!questions.length) {
      finish(words);
      return;
    }
    const shuffled = shuffle(questions);
    setFillQuestions(shuffled);
    setWrongFill([]);
    setFillReviewRound(0);
    setIdx(0);
    setOptions(makeFillOptions(shuffled[0], poolRef.current));
    setSelected(null);
    setAnswered(false);
    setFeedback('');
    setStep(3);
  };

  const beginFillOrFinish = (words: VocabWord[]) => {
    const settings = getFlowSettings();
    if (settings.flow3 && words.length) beginFill(words);
    else finish(words);
  };

  const afterStudy = (remaining: VocabWord[]) => {
    const settings = getFlowSettings();
    if (settings.flow2 && remaining.length) beginQuiz(remaining);
    else beginFillOrFinish(remaining);
  };

  const afterQuiz = () => {
    beginFillOrFinish(sessionWords);
  };

  const afterFill = () => {
    finish(sessionWords);
  };

  const finish = (words: VocabWord[]) => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    markWordsLearned(words);

    const currentBook = activeBookRef.current;
    let nextUnitIndex: number | null = null;
    let nextUnitName = '';
    if (currentBook && 'chapters' in currentBook) {
      const chapter = currentBook.chapters[unitIndex];
      if (chapter) {
        const mastered = getMasteredSet();
        const masteredCount = chapter.words.filter((word) => mastered.has(word.word)).length;
        setUnitProgress(currentBook.id, unitIndex, masteredCount);
        if (masteredCount >= chapter.words.length) {
          const completed = getUnitCompleted();
          if (!completed[currentBook.id] || !completed[currentBook.id][unitIndex]) {
            markUnitCompleted(currentBook.id, unitIndex);
          }
        }
      }
      if (unitIndex + 1 < currentBook.chapters.length) {
        nextUnitIndex = unitIndex + 1;
        nextUnitName = currentBook.chapters[unitIndex + 1]?.name || '';
      }
    }

    setDone({
      words: words.length,
      correct: correctCount,
      wrong: wrongCount,
      nextUnitIndex,
      nextUnitName,
    });
    setStep(4);
  };

  useEffect(() => {
    if (initializedRef.current) return;
    initializedRef.current = true;

    const initialize = async () => {
      try {
        let found: VocabBook | CustomBook | undefined;
        let base: VocabWord[] = [];
        let pool: VocabWord[] = [];
        let nextUnitName = '';

        if (customMode) {
          found = getCustomBooks().find((book) => book.id === bookId);
          if (found) {
            base = found.words || [];
            pool = found.words || [];
            nextUnitName = '自定义词表';
          }
        } else {
          const books = await loadWordBooks();
          found = books.find((book) => String(book.id) === bookId);
          if (found) {
            const chapter = found.chapters[unitIndex] || found.chapters[0];
            const saved = safeGet<VocabWord[]>('studyWords_' + found.id, []);
            const useSaved = (source === 'selected' || source === 'saved') && saved.length > 0;
            base = useSaved ? saved : (chapter ? chapter.words : []);
            pool = getAllBookWords(found);
            nextUnitName = chapter?.name || ('Unit ' + (unitIndex + 1));
          }
        }

        if (!found) {
          setError('没有找到这本词书');
          setLoading(false);
          return;
        }

        const clean = dedupeWords(base);
        activeBookRef.current = found;
        setActiveBook(found);
        setUnitName(nextUnitName);
        setSourceWords(clean);
        poolRef.current = pool;
        setCurrentBookState(found.id, found.title, unitIndex, nextUnitName);

        if (!clean.length) {
          setEmptyReason('none');
          setLoading(false);
          return;
        }

        const mastered = getMasteredSet();
        const available = clean.filter((word) => !mastered.has(word.word));
        if (!available.length) {
          setEmptyReason('mastered');
          setLoading(false);
          return;
        }

        setLoading(false);
        setSessionWords(available);
        const settings = getFlowSettings();
        if (settings.flow1) beginStudy(available);
        else if (settings.flow2) beginQuiz(available);
        else beginFill(available);
      } catch {
        setError('词书加载失败');
        setLoading(false);
      }
    };

    void initialize();
  }, [bookId, customMode, source, unitIndex]);

  const currentStudyWord = sessionWords[idx];
  const currentQuizWord = quizWords[idx] as WrongWord | undefined;
  const currentFill = fillQuestions[idx];
  const correctOption = step === 2 && currentQuizWord
    ? options.indexOf(currentQuizWord.translation)
    : step === 3 && currentFill
      ? options.indexOf(currentFill.word)
      : -1;

  const stepLabel = step === 1
    ? '浏览'
    : step === 2
      ? (reviewRound > 0 ? '复盘 ' + reviewRound : '选择')
      : step === 3
        ? (fillReviewRound > 0 ? '填空复盘 ' + fillReviewRound : '填空')
        : '完成';

  const totalForStep = step === 1
    ? sessionWords.length
    : step === 2
      ? quizWords.length
      : step === 3
        ? fillQuestions.length
        : 0;
  const progressPercent = step === 4
    ? 100
    : totalForStep
      ? Math.round((idx / totalForStep) * 100)
      : 0;

  const optionClass = (index: number) => {
    if (answered) {
      if (index === correctOption) return 'vocab-option is-correct';
      if (index === selected) return 'vocab-option is-wrong';
      return 'vocab-option is-muted';
    }
    return index === selected ? 'vocab-option is-selected' : 'vocab-option';
  };

  const markAsKnown = () => {
    const word = sessionWords[idx];
    if (!word) return;
    markWordKnown(word);
    const next = sessionWords.filter((_, index) => index !== idx);
    setSessionWords(next);
    setShowKnowConfirm(false);
    setRevealed(false);
    if (!next.length) {
      afterStudy(next);
      return;
    }
    if (idx >= next.length) {
      afterStudy(next);
    }
  };

  const skipWord = () => {
    if (idx + 1 < sessionWords.length) {
      setIdx(idx + 1);
      setRevealed(false);
      return;
    }
    afterStudy(sessionWords);
  };

  const confirmAnswer = () => {
    if (selected === null || answered || correctOption < 0) return;
    const isCorrect = selected === correctOption;
    setAnswered(true);
    if (isCorrect) {
      setCorrectCount((value) => value + 1);
      setFeedback('答对了');
    } else {
      setWrongCount((value) => value + 1);
    }

    if (step === 2 && currentQuizWord) {
      const selectedTranslation = options[selected];
      if (!isCorrect) {
        setFeedback(currentQuizWord.word + '  ' + currentQuizWord.translation);
        const wrongItem: WrongWord = {
          ...currentQuizWord,
          wrongOption: selectedTranslation,
          type: 'meaning',
        };
        setWrongQuiz((items) => (
          items.some((item) => item.word === currentQuizWord.word) ? items : [...items, wrongItem]
        ));
        recordWrongWord(wrongItem, 'meaning');
      }
      recordPracticeItem({
        word: currentQuizWord.word,
        sentence: '',
        translation: currentQuizWord.translation,
        en_def: currentQuizWord.en_def || '',
        pos: currentQuizWord.pos || '',
        options,
        correctOption,
        selectedOption: selected,
        type: 'meaning',
      });
    }

    if (step === 3 && currentFill) {
      const selectedWord = options[selected];
      if (!isCorrect) {
        const selectedWordData = poolRef.current.find((word) => word.word === selectedWord);
        setFeedback(selectedWord + '  ' + (selectedWordData?.translation || ''));
        const wrongItem: WrongWord = {
          word: currentFill.word,
          sentence: currentFill.sentence,
          translation: currentFill.translation,
          en_def: currentFill.en_def,
          options,
          correctOption,
          selectedOption: selected,
          type: 'context',
        };
        setWrongFill((items) => (
          items.some((item) => item.word === currentFill.word && item.sentence === currentFill.sentence)
            ? items
            : [...items, wrongItem]
        ));
        recordWrongWord(wrongItem, 'context');
      } else {
        setFeedback('答对了');
      }
      recordPracticeItem({
        word: currentFill.word,
        sentence: currentFill.sentence,
        translation: currentFill.translation,
        en_def: currentFill.en_def,
        pos: '',
        options,
        correctOption,
        selectedOption: selected,
        type: 'context',
      });
    }
  };

  const showNextQuiz = (words: VocabWord[], index: number) => {
    const word = words[index] as WrongWord;
    setOptions(word.wrongOption ? makeReviewOptions(word, poolRef.current) : makeMeaningOptions(word, poolRef.current));
    setIdx(index);
    setSelected(null);
    setAnswered(false);
    setFeedback('');
  };

  const startQuizReview = (list: WrongWord[]) => {
    if (!list.length) {
      afterQuiz();
      return;
    }
    const nextRound = reviewRound + 1;
    const shuffled = shuffle(list);
    setReviewRound(nextRound);
    setQuizWords(shuffled);
    setWrongQuiz([]);
    setIdx(0);
    setOptions(makeReviewOptions(shuffled[0], poolRef.current));
    setSelected(null);
    setAnswered(false);
    setFeedback('');
    setStep(2);
    toast({ title: '第 ' + nextRound + ' 轮复盘', description: shuffled.length + ' 道题。', variant: 'info' });
  };

  const startFillReview = (list: WrongWord[]) => {
    const questions = list
      .filter((item) => item.sentence)
      .map((item) => ({
        word: item.word,
        sentence: item.sentence || '',
        translation: item.translation,
        en_def: item.en_def || '',
      }));
    if (!questions.length) {
      afterFill();
      return;
    }
    const shuffled = shuffle(questions);
    const nextRound = fillReviewRound + 1;
    setFillQuestions(shuffled);
    setWrongFill([]);
    setFillReviewRound(nextRound);
    setIdx(0);
    setOptions(makeFillOptions(shuffled[0], poolRef.current));
    setSelected(null);
    setAnswered(false);
    setFeedback('');
    setStep(3);
    toast({ title: '第 ' + nextRound + ' 轮填空复盘', description: shuffled.length + ' 道题。', variant: 'info' });
  };

  const nextQuestion = () => {
    if (!answered) return;
    if (step === 2) {
      if (idx + 1 < quizWords.length) {
        showNextQuiz(quizWords, idx + 1);
      } else if (wrongQuiz.length) {
        startQuizReview(wrongQuiz);
      } else {
        afterQuiz();
      }
      return;
    }
    if (step === 3) {
      if (idx + 1 < fillQuestions.length) {
        const next = fillQuestions[idx + 1];
        setIdx(idx + 1);
        setOptions(makeFillOptions(next, poolRef.current));
        setSelected(null);
        setAnswered(false);
        setFeedback('');
      } else if (wrongFill.length) {
        startFillReview(wrongFill);
      } else {
        afterFill();
      }
    }
  };

  const completeAndReturn = (continueNext = false) => {
    const book = activeBookRef.current;
    let finalUnitIndex = unitIndex;
    let finalUnitName = unitName;
    if (book && done.nextUnitIndex !== null) {
      finalUnitIndex = done.nextUnitIndex;
      finalUnitName = done.nextUnitName || unitName;
    }
    if (book) setCurrentBookState(book.id, book.title, finalUnitIndex, finalUnitName);

    const { records, newlyChecked } = markTodayChecked();
    if (newlyChecked) {
      const stats = calcCheckinStats(records);
      getMaxStreak(records);
      saveCelebration({
        streakDays: stats.streakDays,
        totalDays: stats.totalDays,
        milestoneMsg: getMilestoneMessage(stats.streakDays),
        timestamp: Date.now(),
      });
    }
    if (continueNext && book && done.nextUnitIndex !== null) {
      navigate('/vocab/study/' + book.id + '/' + done.nextUnitIndex + '?source=unit');
      return;
    }
    navigate('/vocab');
  };

  const restartMastered = () => {
    if (!sourceWords.length) return;
    finishedRef.current = false;
    setEmptyReason(null);
    beginStudy(sourceWords);
  };

  if (loading) {
    return <div className="vocab-study-page"><div className="vocab-loading-page"><Spinner /> 正在准备这一组</div></div>;
  }

  if (error || !activeBook) {
    return (
      <div className="vocab-study-page">
        <Panel>
          <div className="vocab-finish">
            <h1 className="vocab-finish-title">{error || '没有找到这本词书'}</h1>
            <button type="button" className="vocab-btn vocab-btn-primary" onClick={() => navigate('/vocab/books')}>返回词书列表</button>
          </div>
        </Panel>
      </div>
    );
  }

  if (emptyReason) {
    return (
      <div className="vocab-study-page">
        <Panel>
          <div className="vocab-finish">
            <p className="vocab-kicker">{activeBook.title}</p>
            <h1 className="vocab-finish-title">{emptyReason === 'mastered' ? '这一组已经全部掌握' : '这一组还没有单词'}</h1>
            <p className="vocab-muted">
              {emptyReason === 'mastered' ? '已掌握的词不会再进入学习流程。想重新过一遍也可以。' : '换一组，或者先去词书里加单词。'}
            </p>
            <div className="vocab-finish-actions">
              {emptyReason === 'mastered' ? (
                <button type="button" className="vocab-btn vocab-btn-outline" onClick={restartMastered}>
                  <RotateCcw className="h-4 w-4" />
                  重新学一遍
                </button>
              ) : null}
              <button type="button" className="vocab-btn vocab-btn-primary" onClick={() => navigate('/vocab')}>回词汇首页</button>
            </div>
          </div>
        </Panel>
      </div>
    );
  }

  const settings = getFlowSettings();
  const enabledSteps = [settings.flow1 ? 1 : 0, settings.flow2 ? 2 : 0, settings.flow3 ? 3 : 0].filter(Boolean);
  const accuracy = correctCount + wrongCount
    ? Math.round((correctCount / (correctCount + wrongCount)) * 100)
    : 100;

  const isLastQuestion = step === 2
    ? idx + 1 >= quizWords.length
    : step === 3
      ? idx + 1 >= fillQuestions.length
      : false;
  const hasWrongThisRound = step === 2 ? wrongQuiz.length > 0 : wrongFill.length > 0;
  const nextLabel = isLastQuestion
    ? (hasWrongThisRound ? '复盘错题' : (step === 2 && settings.flow3 ? '进入填空' : '完成'))
    : '下一题';
  const countLabel = step === 1
    ? (sessionWords.length ? idx + 1 : 0) + ' / ' + sessionWords.length
    : step === 2
      ? (quizWords.length ? idx + 1 : 0) + ' / ' + quizWords.length
      : step === 3
        ? (fillQuestions.length ? idx + 1 : 0) + ' / ' + fillQuestions.length
        : '';

  return (
    <div className="vocab-study-page">
      <div className="vocab-study-top">
        <button
          type="button"
          className="vocab-back-link"
          onClick={() => {
            if (step === 4) completeAndReturn(false);
            else navigate('/vocab');
          }}
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          退出
        </button>
        <div className="min-w-0 flex-1">
          <p className="vocab-kicker">{activeBook.title}</p>
          <div className="vocab-study-title-row">
            <h1 className="vocab-study-unit">{unitName}</h1>
            <span className="vocab-study-mode">{stepLabel}</span>
          </div>
        </div>
        <span className="vocab-study-count">{countLabel}</span>
      </div>

      <div className="vocab-study-progress">
        <div className="vocab-study-progress-fill" style={{ width: progressPercent + '%' }} />
      </div>

      <div className="vocab-flow-dots" aria-label="学习流程">
        {enabledSteps.map((flowStep) => {
          const label = flowStep === 1 ? '浏览' : flowStep === 2 ? '选择' : '填空';
          const state = step === flowStep ? 'is-current' : step > flowStep ? 'is-past' : '';
          return (
            <span key={flowStep} className={'vocab-flow-dot ' + state}>
              <span className="vocab-flow-dot-mark" />
              {label}
            </span>
          );
        })}
      </div>

      {step === 1 ? (
        <Panel className="vocab-study-card">
          <div className="vocab-study-card-meta">
            <span>先看一遍</span>
            <span>{currentStudyWord?.pos || ''}</span>
          </div>
          <h2 className="vocab-study-word">{currentStudyWord?.word || ''}</h2>
          {revealed ? (
            <div className="vocab-study-meaning">
              <p className="vocab-study-translation">{currentStudyWord?.translation || ''}</p>
              {currentStudyWord?.en_def ? <p className="vocab-muted">{currentStudyWord.en_def}</p> : null}
            </div>
          ) : (
            <button type="button" className="vocab-reveal" onClick={() => setRevealed(true)}>
              看释义
            </button>
          )}

          {revealed ? (
            <div className="vocab-study-actions">
              <button type="button" className="vocab-btn vocab-btn-outline" onClick={() => setShowKnowConfirm(true)}>
                已会，标熟
              </button>
              <button type="button" className="vocab-btn vocab-btn-primary" onClick={skipWord}>
                下一个
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          ) : null}
        </Panel>
      ) : null}

      {step === 2 && currentQuizWord ? (
        <Panel className="vocab-study-card">
          <div className="vocab-study-card-meta">
            <span>{reviewRound > 0 ? '第 ' + reviewRound + ' 轮复盘' : '选出正确释义'}</span>
            <span>错题 {wrongQuiz.length}</span>
          </div>
          <h2 className="vocab-question-word">{currentQuizWord.word}</h2>
          <div className="vocab-options">
            {options.map((option, index) => (
              <button
                key={option + index}
                type="button"
                className={optionClass(index)}
                onClick={() => {
                  if (answered) return;
                  setSelected(index === selected ? null : index);
                }}
                disabled={answered}
              >
                <span className="vocab-option-label">{String.fromCharCode(65 + index)}</span>
                <span className="vocab-option-text">{option}</span>
              </button>
            ))}
          </div>

          {!answered && selected !== null ? (
            <div className="vocab-study-actions is-single">
              <button type="button" className="vocab-btn vocab-btn-primary" onClick={confirmAnswer}>确认</button>
            </div>
          ) : null}
          {answered ? <p className={feedback === '答对了' ? 'vocab-feedback is-correct' : 'vocab-feedback'}>{feedback}</p> : null}
          {answered ? (
            <div className="vocab-study-actions is-single">
              <button type="button" className="vocab-btn vocab-btn-primary" onClick={nextQuestion}>
                {nextLabel}
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          ) : null}
        </Panel>
      ) : null}

      {step === 3 && currentFill ? (
        <Panel className="vocab-study-card">
          <div className="vocab-study-card-meta">
            <span>{fillReviewRound > 0 ? '第 ' + fillReviewRound + ' 轮复盘' : '把单词填回句子里'}</span>
            <span>错题 {wrongFill.length}</span>
          </div>
          <p className="vocab-fill-sentence">{currentFill.sentence}</p>
          <div className="vocab-options">
            {options.map((option, index) => (
              <button
                key={option + index}
                type="button"
                className={optionClass(index)}
                onClick={() => {
                  if (answered) return;
                  setSelected(index === selected ? null : index);
                }}
                disabled={answered}
              >
                <span className="vocab-option-label">{String.fromCharCode(65 + index)}</span>
                <span className="vocab-option-text">{option}</span>
              </button>
            ))}
          </div>

          {!answered && selected !== null ? (
            <div className="vocab-study-actions is-single">
              <button type="button" className="vocab-btn vocab-btn-primary" onClick={confirmAnswer}>确认</button>
            </div>
          ) : null}
          {answered ? <p className={feedback === '答对了' ? 'vocab-feedback is-correct' : 'vocab-feedback'}>{feedback}</p> : null}
          {answered ? (
            <div className="vocab-study-actions is-single">
              <button type="button" className="vocab-btn vocab-btn-primary" onClick={nextQuestion}>
                {nextLabel}
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          ) : null}
        </Panel>
      ) : null}

      {step === 4 ? (
        <Panel className="vocab-finish-card">
          <p className="vocab-kicker">本轮完成</p>
          <h2 className="vocab-finish-title">{done.words ? done.words + ' 个词' : '这一轮结束了'}</h2>
          <p className="vocab-finish-copy">整轮学习已经记下来，回首页会写今天的打卡。</p>
          <div className="vocab-finish-stats">
            <div><strong>{accuracy}%</strong><span>正确率</span></div>
            <div><strong>{correctCount}</strong><span>答对</span></div>
            <div><strong>{wrongCount}</strong><span>答错</span></div>
          </div>
          {done.nextUnitIndex !== null ? (
            <p className="vocab-finish-next">下一组：{done.nextUnitName || 'Unit ' + (done.nextUnitIndex + 1)}</p>
          ) : null}
          <div className="vocab-finish-actions">
            <button type="button" className="vocab-btn vocab-btn-primary" onClick={() => completeAndReturn(done.nextUnitIndex !== null)}>
              {done.nextUnitIndex !== null ? '继续下一组' : '回词汇首页'}
              <ArrowRight className="h-4 w-4" />
            </button>
            <button type="button" className="vocab-btn vocab-btn-quiet" onClick={() => completeAndReturn(false)}>
              先回首页
            </button>
          </div>
        </Panel>
      ) : null}

      <Modal
        open={showKnowConfirm}
        title="标记为已会"
        description="标熟后，这个词不会再出现在学习流程里。"
        onClose={() => setShowKnowConfirm(false)}
        footer={
          <>
            <button type="button" className="vocab-btn vocab-btn-quiet" onClick={() => setShowKnowConfirm(false)}>取消</button>
            <button type="button" className="vocab-btn vocab-btn-primary" onClick={markAsKnown}>确定标熟</button>
          </>
        }
      >
        <p className="vocab-word-confirm">{currentStudyWord?.word || ''}</p>
        <p className="vocab-muted">{currentStudyWord?.translation || ''}</p>
      </Modal>
    </div>
  );
}
