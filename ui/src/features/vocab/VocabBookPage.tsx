import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Check, ChevronDown, Info, Play } from 'lucide-react';
import type { SelectionState, VocabBook, VocabWord } from './types';
import { getCachedWordBooks, loadWordBooks } from './book-loader';
import { getBookProgress, markWordKnown } from './store';
import { getMasteredSet } from './word-status';
import { safeGet, safeSet } from './storage';
import { usePageShow } from './use-page-show';
import { useToast } from '@/components/ui/toast-context';
import { EmptyState, InlineNote, Modal, PageHead, Panel, Spinner, VocabNav } from './components';
import { getBookEnglishTitle, getBookStyle } from './book-ui';

export function VocabBookPage() {
  const params = useParams();
  const navigate = useNavigate();
  const { toast } = useToast();
  const bookId = Number(params.bookId);
  const [book, setBook] = useState<VocabBook | undefined>(() => getCachedWordBooks().find((item) => item.id === bookId));
  const [loading, setLoading] = useState(!book);
  const [expanded, setExpanded] = useState<Record<number, boolean>>({ 0: true });
  const [selectedUnits, setSelectedUnits] = useState<number[]>([]);
  const [selectedWords, setSelectedWords] = useState<Record<string, boolean>>({});
  const [detail, setDetail] = useState<{ word: VocabWord; unitIndex: number; wordIndex: number } | null>(null);
  const [, setRevision] = useState(0);

  usePageShow(() => {
    loadWordBooks()
      .then((books) => {
        setBook(books.find((item) => item.id === bookId));
        setLoading(false);
      })
      .catch(() => setLoading(false));
  });

  useEffect(() => {
    if (!book) return;
    const saved = safeGet<SelectionState>('bookSelection_' + book.id, { selectedChapters: [], selectedWords: {} });
    const hasSaved = saved.selectedChapters.length > 0 || Object.keys(saved.selectedWords || {}).length > 0;
    if (hasSaved) {
      setSelectedUnits(saved.selectedChapters.map(Number));
      setSelectedWords(saved.selectedWords || {});
      return;
    }
    if (book.chapters[0]) {
      const map: Record<string, boolean> = {};
      book.chapters[0].words.forEach((_, wordIndex) => { map['0_' + wordIndex] = true; });
      setSelectedUnits([0]);
      setSelectedWords(map);
    }
  }, [book]);

  if (loading) {
    return (
      <div className="vocab-page">
        <VocabNav />
        <div className="vocab-loading-page"><Spinner /> 正在读取词书</div>
      </div>
    );
  }

  if (!book) {
    return (
      <div className="vocab-page">
        <VocabNav />
        <Panel><EmptyState title="没有找到这本词书" action={<button type="button" className="vocab-btn vocab-btn-primary" onClick={() => navigate('/vocab/books')}>返回词书列表</button>} /></Panel>
      </div>
    );
  }

  const style = getBookStyle(book);
  const progress = getBookProgress(book);
  const mastered = getMasteredSet();

  const isWordSelected = (unitIndex: number, wordIndex: number) => Boolean(selectedWords[unitIndex + '_' + wordIndex]);

  const toggleUnit = (unitIndex: number) => {
    const chapter = book.chapters[unitIndex];
    if (!chapter) return;
    const allSelected = chapter.words.every((_, wordIndex) => selectedWords[unitIndex + '_' + wordIndex]);
    const nextWords = { ...selectedWords };
    chapter.words.forEach((_, wordIndex) => {
      if (allSelected) delete nextWords[unitIndex + '_' + wordIndex];
      else nextWords[unitIndex + '_' + wordIndex] = true;
    });
    setSelectedWords(nextWords);
    setSelectedUnits((units) => allSelected ? units.filter((item) => item !== unitIndex) : Array.from(new Set([...units, unitIndex])));
  };

  const toggleWord = (unitIndex: number, wordIndex: number) => {
    const key = unitIndex + '_' + wordIndex;
    setSelectedWords((current) => {
      const next = { ...current };
      if (next[key]) delete next[key];
      else next[key] = true;
      return next;
    });
  };

  const selectedList: VocabWord[] = [];
  book.chapters.forEach((chapter, unitIndex) => {
    chapter.words.forEach((word, wordIndex) => {
      if (selectedWords[unitIndex + '_' + wordIndex]) selectedList.push(word);
    });
  });

  const unitNames = selectedUnits
    .slice()
    .sort((a, b) => a - b)
    .map((unitIndex) => book.chapters[unitIndex]?.name)
    .filter(Boolean);

  const persistSelection = (units: number[], wordsMap: Record<string, boolean>, studyWords: VocabWord[], unitIndex: number, unitName: string, displayName?: string) => {
    safeSet('bookSelection_' + book.id, { selectedChapters: units, selectedWords: wordsMap });
    safeSet('studyWords_' + book.id, studyWords);
    safeSet('currentBook', book.title);
    safeSet('currentBookId', book.id);
    safeSet('current_book_id', book.id);
    safeSet('currentUnitIdx', unitIndex);
    safeSet('currentUnitName', unitName);
    safeSet('multiUnitDisplay_' + book.id, displayName ?? unitNames.join(' · '));
  };

  const studySelection = () => {
    if (!selectedList.length) {
      toast({ title: '还没有选单词', description: '先勾一个 Unit，或者点词条前的圆点。', variant: 'info' });
      return;
    }
    const unitIndex = selectedUnits.length === 1 ? selectedUnits[0] : 0;
    const unitName = selectedUnits.length === 1 ? (book.chapters[selectedUnits[0]]?.name || '第一组') : '自定义选词';
    persistSelection(selectedUnits, selectedWords, selectedList, unitIndex, unitName);
    navigate('/vocab/study/' + book.id + '/' + unitIndex + '?source=selected');
  };

  const startUnit = (unitIndex: number) => {
    const chapter = book.chapters[unitIndex];
    if (!chapter) return;
    const wordsMap: Record<string, boolean> = {};
    chapter.words.forEach((_, wordIndex) => { wordsMap[unitIndex + '_' + wordIndex] = true; });
    setSelectedUnits([unitIndex]);
    setSelectedWords(wordsMap);
    persistSelection([unitIndex], wordsMap, chapter.words, unitIndex, chapter.name, chapter.name);
    navigate('/vocab/study/' + book.id + '/' + unitIndex + '?source=unit');
  };

  return (
    <div className="vocab-page">
      <VocabNav />
      <button type="button" className="vocab-back-link" onClick={() => navigate('/vocab/books')}>
        <ArrowLeft className="h-3.5 w-3.5" />
        所有词书
      </button>
      <PageHead
        title={getBookEnglishTitle(book.title)}
        description={book.desc}
        actions={
          <button type="button" className="vocab-btn vocab-btn-primary" onClick={studySelection}>
            <Play className="h-4 w-4" />
            学习已选 {selectedList.length} 词
          </button>
        }
      />

      <Panel className="vocab-book-summary">
        <div className="vocab-book-summary-top">
          <div className="vocab-cover vocab-cover-lg" style={{ background: style.tint, color: style.accent }}>
            <span>{style.letter}</span>
          </div>
          <div className="min-w-0 flex-1">
            <p className="vocab-muted">已掌握 {progress.learnedCount} / {progress.totalWords}</p>
            <div className="vocab-progress vocab-progress-spaced">
              <div className="vocab-progress-fill" style={{ width: progress.progress + '%', background: style.accent }} />
            </div>
          </div>
          <p className="vocab-summary-percent">{progress.progress}%</p>
        </div>
        <InlineNote>每个 Unit 可以整组勾选，也可以只挑几个词。已掌握的词不会再次进入学习。</InlineNote>
      </Panel>

      <div className="vocab-unit-list">
        {book.chapters.map((chapter, unitIndex) => {
          const unitSelectedCount = chapter.words.filter((_, wordIndex) => isWordSelected(unitIndex, wordIndex)).length;
          const unitMastered = chapter.words.filter((word) => mastered.has(word.word)).length;
          const allSelected = unitSelectedCount === chapter.words.length && chapter.words.length > 0;
          const isOpen = Boolean(expanded[unitIndex]);
          return (
            <Panel key={chapter.name} className="vocab-unit">
              <div className="vocab-unit-head">
                <button
                  type="button"
                  className={allSelected ? 'vocab-check is-checked' : 'vocab-check'}
                  onClick={() => toggleUnit(unitIndex)}
                  aria-label={allSelected ? '取消选择这个 Unit' : '选择这个 Unit'}
                >
                  {allSelected ? <Check className="h-3.5 w-3.5" /> : null}
                </button>
                <button
                  type="button"
                  className="vocab-unit-title"
                  onClick={() => setExpanded((current) => ({ ...current, [unitIndex]: !current[unitIndex] }))}
                >
                  <span>{chapter.name}</span>
                  <span className="vocab-muted">{chapter.words.length} 词 · 已掌握 {unitMastered}</span>
                </button>
                <button type="button" className="vocab-btn vocab-btn-quiet vocab-btn-sm" onClick={() => startUnit(unitIndex)}>
                  开始
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  className={isOpen ? 'vocab-chevron is-open' : 'vocab-chevron'}
                  aria-label={isOpen ? '收起 Unit' : '展开 Unit'}
                  onClick={() => setExpanded((current) => ({ ...current, [unitIndex]: !current[unitIndex] }))}
                >
                  <ChevronDown className="h-4 w-4" />
                </button>
              </div>

              {isOpen ? (
                <div className="vocab-word-list">
                  {chapter.words.map((word, wordIndex) => {
                    const selected = isWordSelected(unitIndex, wordIndex);
                    const known = mastered.has(word.word);
                    return (
                      <div key={word.word} className={known ? 'vocab-word-row is-known' : 'vocab-word-row'}>
                        <button
                          type="button"
                          className={selected ? 'vocab-check is-checked' : 'vocab-check'}
                          onClick={() => toggleWord(unitIndex, wordIndex)}
                          aria-label={selected ? '取消选择单词' : '选择单词'}
                        >
                          {selected ? <Check className="h-3.5 w-3.5" /> : null}
                        </button>
                        <button type="button" className="vocab-word-main" onClick={() => setDetail({ word, unitIndex, wordIndex })}>
                          <span className="vocab-word-en">{word.word}</span>
                          <span className="vocab-word-cn">{word.translation}</span>
                        </button>
                        {known ? <span className="vocab-status is-done">已掌握</span> : null}
                        <button
                          type="button"
                          className="vocab-icon-btn"
                          aria-label="查看单词详情"
                          onClick={() => setDetail({ word, unitIndex, wordIndex })}
                        >
                          <Info className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </Panel>
          );
        })}
      </div>

      <div className="vocab-sticky-bar">
        <span className="vocab-muted">已选 {selectedList.length} 个词{unitNames.length ? ' · ' + unitNames.join(' · ') : ''}</span>
        <button type="button" className="vocab-btn vocab-btn-primary" onClick={studySelection}>
          开始学习
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>

      <Modal
        open={Boolean(detail)}
        title={detail?.word.word || ''}
        onClose={() => setDetail(null)}
        footer={detail ? (
          mastered.has(detail.word.word) ? null : (
            <button
              type="button"
              className="vocab-btn vocab-btn-primary"
              onClick={() => {
                markWordKnown(detail.word);
                setRevision((value) => value + 1);
                toast({ title: '已标记掌握', description: '这个词不会再进入学习流程。', variant: 'success' });
              }}
            >
              标记已掌握
            </button>
          )
        ) : null}
      >
        {detail ? (
          <div className="vocab-word-detail">
            <p className="vocab-word-detail-translation">{detail.word.translation}</p>
            {detail.word.en_def ? <p className="vocab-muted">{detail.word.en_def}</p> : null}
            {detail.word.sentences?.length ? (
              <div className="vocab-sentence-list">
                {detail.word.sentences.map((sentence, index) => (
                  <p key={index} className="vocab-sentence">
                    {sentence.split('______').map((part, partIndex, all) => (
                      <span key={partIndex}>
                        {part}
                        {partIndex < all.length - 1 ? <mark>{detail.word.word}</mark> : null}
                      </span>
                    ))}
                  </p>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
