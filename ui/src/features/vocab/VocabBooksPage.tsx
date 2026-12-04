import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Plus } from 'lucide-react';
import type { CustomBook, VocabBook } from './types';
import { getCachedWordBooks, loadWordBooks } from './book-loader';
import { getBookProgress, getCustomBooks } from './store';
import { usePageShow } from './use-page-show';
import { useToast } from '@/components/ui/toast-context';
import { EmptyState, PageHead, Panel, VocabNav } from './components';
import { getBookEnglishTitle, getBookStyle } from './book-ui';

export function VocabBooksPage() {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [books, setBooks] = useState<VocabBook[]>(getCachedWordBooks());
  const [customBooks, setCustomBooks] = useState<CustomBook[]>(getCustomBooks());
  const [loading, setLoading] = useState(getCachedWordBooks().length === 0);

  usePageShow(() => {
    setCustomBooks(getCustomBooks());
    loadWordBooks()
      .then((next) => {
        setBooks(next);
        setLoading(false);
      })
      .catch(() => {
        setLoading(false);
        toast({ title: '词书加载失败', description: '请刷新页面重试。', variant: 'error' });
      });
  });

  return (
    <div className="vocab-page">
      <VocabNav />
      <PageHead
        title="词书"
        description="内置六本，也可以把自己的单词表做成一本。"
        actions={
          <button type="button" className="vocab-btn vocab-btn-outline" onClick={() => navigate('/vocab/settings?tab=books')}>
            <Plus className="h-4 w-4" />
            新建
          </button>
        }
      />

      {loading ? (
        <div className="vocab-book-grid">
          {Array.from({ length: 6 }).map((_, index) => (
            <div key={index} className="vocab-book-card vocab-book-skeleton">
              <div className="vocab-cover vocab-skeleton-cover" />
              <div className="flex-1 space-y-2">
                <div className="vocab-skeleton-line w-3/4" />
                <div className="vocab-skeleton-line w-1/2" />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="vocab-book-grid">
          {books.map((book) => {
            const style = getBookStyle(book);
            const progress = getBookProgress(book);
            const selected = localStorage.getItem('multiUnitDisplay_' + book.id)
              ? String(localStorage.getItem('multiUnitDisplay_' + book.id))
              : '';
            return (
              <button
                key={book.id}
                type="button"
                className="vocab-book-card"
                onClick={() => navigate('/vocab/book/' + book.id)}
              >
                <div className="vocab-cover" style={{ background: style.tint, color: style.accent }}>
                  <span>{style.letter}</span>
                </div>
                <div className="min-w-0 flex-1 text-left">
                  <p className="vocab-book-card-title">{getBookEnglishTitle(book.title)}</p>
                  <p className="vocab-muted">{progress.totalWords} 词{selected ? ' · ' + selected : ''}</p>
                  <div className="vocab-mini-progress">
                    <div className="vocab-mini-progress-fill" style={{ width: progress.progress + '%', background: style.accent }} />
                  </div>
                </div>
                <div className="vocab-book-card-meta">
                  <span>{progress.progress}%</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </div>
              </button>
            );
          })}
        </div>
      )}

      <div className="vocab-section-gap">
        <div className="vocab-section-heading">
          <h2 className="vocab-panel-title">自己的词书</h2>
          <button type="button" className="vocab-text-link" onClick={() => navigate('/vocab/settings?tab=books')}>
            <Plus className="h-3.5 w-3.5" />
            管理
          </button>
        </div>
        {customBooks.length ? (
          <div className="vocab-custom-grid">
            {customBooks.map((book) => {
              const progress = getBookProgress(book);
              return (
                <Panel key={book.id} className="vocab-custom-book">
                  <div className="vocab-custom-cover">
                    {book.cover ? <img src={book.cover} alt="" /> : <span>{book.title.slice(0, 1)}</span>}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="vocab-book-card-title">{book.title}</p>
                    <p className="vocab-muted">{book.words.length} 词 · 已掌握 {progress.learnedCount}</p>
                  </div>
                  <button
                    type="button"
                    className="vocab-btn vocab-btn-quiet vocab-btn-sm"
                    onClick={() => {
                      if (!book.words.length) {
                        toast({ title: '这本词书还是空的', description: '先去管理页加几个单词。', variant: 'info' });
                        navigate('/vocab/settings?tab=books');
                        return;
                      }
                      navigate('/vocab/study/' + encodeURIComponent(book.id) + '/0?mode=custom');
                    }}
                  >
                    学习
                  </button>
                </Panel>
              );
            })}
          </div>
        ) : (
          <Panel>
            <EmptyState
              title="还没有自己的词书"
              description="把阅读中遇到的词收进自制词书，或者新建一本。"
              action={
                <button type="button" className="vocab-btn vocab-btn-primary" onClick={() => navigate('/vocab/settings?tab=books')}>
                  新建词书
                </button>
              }
            />
          </Panel>
        )}
      </div>
    </div>
  );
}
