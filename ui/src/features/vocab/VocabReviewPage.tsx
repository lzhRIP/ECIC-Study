import { useState } from 'react';
import { ArrowUpDown, Check, Trash2 } from 'lucide-react';
import type { WrongWord } from './types';
import { getWrongWords, saveWrongWords } from './store';
import { usePageShow } from './use-page-show';
import { useToast } from '@/components/ui/toast-context';
import { EmptyState, Modal, PageHead, Panel, VocabNav } from './components';

function keyOf(word: WrongWord) {
  return (word.type === 'context' ? 'context:' : 'meaning:') + word.word + ':' + (word.sentence || '');
}

function sortList(words: WrongWord[], mode: 'time' | 'count') {
  return [...words].sort((left, right) => {
    if (mode === 'count') return (right.wrongCount || 1) - (left.wrongCount || 1);
    return (right.wrongTimestamp || 0) - (left.wrongTimestamp || 0);
  });
}

export function VocabReviewPage() {
  const { toast } = useToast();
  const [words, setWords] = useState<WrongWord[]>(getWrongWords());
  const [sortMode, setSortMode] = useState<'time' | 'count'>('time');
  const [editMode, setEditMode] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [review, setReview] = useState<WrongWord | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const reload = () => {
    setWords(getWrongWords());
    setEditMode(false);
    setSelected([]);
  };

  usePageShow(reload);

  const meaningWords = sortList(words.filter((word) => word.type !== 'context'), sortMode);
  const contextWords = sortList(words.filter((word) => word.type === 'context'), sortMode);

  const toggle = (word: WrongWord) => {
    const key = keyOf(word);
    setSelected((current) => current.includes(key) ? current.filter((item) => item !== key) : [...current, key]);
  };

  const removeSelected = () => {
    const next = words.filter((word) => !selected.includes(keyOf(word)));
    saveWrongWords(next);
    setWords(next);
    setSelected([]);
    setEditMode(false);
    setConfirmDelete(false);
    toast({ title: '错题已删除', variant: 'success' });
  };

  const renderRow = (word: WrongWord, context: boolean) => {
    const checked = selected.includes(keyOf(word));
    return (
      <div key={keyOf(word)} className={checked ? 'vocab-review-row is-selected' : 'vocab-review-row'}>
        {editMode ? (
          <button
            type="button"
            className={checked ? 'vocab-check is-checked' : 'vocab-check'}
            onClick={() => toggle(word)}
            aria-label={checked ? '取消选择' : '选择错题'}
          >
            {checked ? <Check className="h-3.5 w-3.5" /> : null}
          </button>
        ) : null}
        <button
          type="button"
          className="vocab-review-main"
          onClick={() => {
            if (editMode) toggle(word);
            else setReview(word);
          }}
        >
          <span className="vocab-review-word">{word.word}</span>
          <span className="vocab-review-translation">{word.translation}</span>
          {context ? <span className="vocab-review-sentence">{word.sentence}</span> : null}
          {!context && word.en_def ? <span className="vocab-review-endef">{word.en_def}</span> : null}
        </button>
        <div className="vocab-review-meta">
          {word.wrongCount && word.wrongCount > 1 ? <span>{word.wrongCount} 次</span> : null}
          {!editMode ? <span className="vocab-review-open">{context ? '复盘' : '查看'}</span> : null}
        </div>
      </div>
    );
  };

  return (
    <div className="vocab-page">
      <VocabNav />
      <PageHead
        title="错题本"
        description="做错的释义和例句都留在这里。可以按时间或错误次数看。"
        actions={
          <>
            <button type="button" className="vocab-btn vocab-btn-outline" onClick={() => setSortMode((mode) => mode === 'time' ? 'count' : 'time')}>
              <ArrowUpDown className="h-3.5 w-3.5" />
              {sortMode === 'time' ? '按时间' : '按次数'}
            </button>
            <button type="button" className={editMode ? 'vocab-btn vocab-btn-primary' : 'vocab-btn vocab-btn-quiet'} onClick={() => {
              setEditMode((value) => !value);
              setSelected([]);
            }}>
              {editMode ? '完成' : '编辑'}
            </button>
          </>
        }
      />

      {editMode ? (
        <div className="vocab-edit-bar">
          <span>已选 {selected.length} 条</span>
          <button type="button" className="vocab-btn vocab-btn-danger" disabled={!selected.length} onClick={() => setConfirmDelete(true)}>
            <Trash2 className="h-3.5 w-3.5" />
            删除选中
          </button>
        </div>
      ) : null}

      <div className="vocab-review-grid">
        <Panel>
          <div className="vocab-panel-heading">
            <div>
              <h2 className="vocab-panel-title">单词释义</h2>
              <p className="vocab-muted">来自四选一练习</p>
            </div>
            <span className="vocab-count">{meaningWords.length}</span>
          </div>
          {meaningWords.length ? (
            <div className="vocab-review-list">{meaningWords.map((word) => renderRow(word, false))}</div>
          ) : (
            <EmptyState title="没有词义错题" description="答对之后，这里就会空下来。" />
          )}
        </Panel>

        <Panel>
          <div className="vocab-panel-heading">
            <div>
              <h2 className="vocab-panel-title">例句填空</h2>
              <p className="vocab-muted">来自原句挖空练习</p>
            </div>
            <span className="vocab-count">{contextWords.length}</span>
          </div>
          {contextWords.length ? (
            <div className="vocab-review-list">{contextWords.map((word) => renderRow(word, true))}</div>
          ) : (
            <EmptyState title="没有语境错题" description="例句做错后会收在这里。" />
          )}
        </Panel>
      </div>

      <Modal
        open={Boolean(review)}
        title={review?.word || '错题复盘'}
        description={review ? review.translation : undefined}
        onClose={() => setReview(null)}
        wide
      >
        {review ? (
          <div className="vocab-review-detail">
            {review.sentence ? <p className="vocab-fill-sentence">{review.sentence}</p> : null}
            {review.en_def ? <p className="vocab-muted">{review.en_def}</p> : null}
            {review.options?.length ? (
              <div className="vocab-options">
                {review.options.map((option, index) => {
                  const correct = index === review.correctOption;
                  const selected = index === review.selectedOption;
                  return (
                    <div key={option + index} className={'vocab-option ' + (correct ? 'is-correct' : selected ? 'is-wrong' : 'is-muted')}>
                      <span className="vocab-option-label">{String.fromCharCode(65 + index)}</span>
                      <span className="vocab-option-text">{option}</span>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="vocab-review-answer">正确释义：{review.translation}</p>
            )}
            {review.wrongOption ? <p className="vocab-muted">上次选的是：{review.wrongOption}</p> : null}
          </div>
        ) : null}
      </Modal>

      <Modal
        open={confirmDelete}
        title="删除错题"
        description={'会删掉选中的 ' + selected.length + ' 条记录。'}
        onClose={() => setConfirmDelete(false)}
        footer={
          <>
            <button type="button" className="vocab-btn vocab-btn-quiet" onClick={() => setConfirmDelete(false)}>取消</button>
            <button type="button" className="vocab-btn vocab-btn-danger" onClick={removeSelected}>删除</button>
          </>
        }
      >
        <p className="vocab-muted">删除后不会影响已经学过的单词和打卡记录。</p>
      </Modal>
    </div>
  );
}
