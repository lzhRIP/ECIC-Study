import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, BookOpen, CalendarDays, ListChecks, Plus, RefreshCw } from 'lucide-react';
import type { Celebration, VocabBook, CustomBook } from './types';
import { getCachedWordBooks, loadWordBooks } from './book-loader';
import { isCheckedInToday } from './checkin';
import { consumeCelebration, getBookProgress, getCheckinRecords, getCurrentBookState, getCustomBooks, getStats } from './store';
import { usePageShow } from './use-page-show';
import { useToast } from '@/components/ui/toast-context';
import { EmptyState, Modal, PageHead, Panel, Stat, VocabNav } from './components';
import { getBookStyle } from './book-ui';

export function VocabHomePage() {
  const navigate = useNavigate();
  const { toast } = useToast();
  const initial = getCurrentBookState();
  const [books, setBooks] = useState<VocabBook[]>(getCachedWordBooks());
  const [customBooks, setCustomBooks] = useState<CustomBook[]>(getCustomBooks());
  const [current, setCurrent] = useState(initial);
  const [stats, setStats] = useState(getStats());
  const [loading, setLoading] = useState(getCachedWordBooks().length === 0);
  const [celebration, setCelebration] = useState<Celebration | null>(null);

  const refresh = () => {
    setCurrent(getCurrentBookState());
    setCustomBooks(getCustomBooks());
    setStats(getStats());
    const pending = consumeCelebration();
    if (pending) setCelebration(pending);
    loadWordBooks()
      .then((next) => {
        setBooks(next);
        setLoading(false);
      })
      .catch(() => {
        setLoading(false);
        toast({ title: '词书加载失败', description: '请刷新页面重试。', variant: 'error' });
      });
  };

  usePageShow(refresh);

  const activeBook: VocabBook | CustomBook | undefined =
    books.find((book) => String(book.id) === String(current.id)) ||
    customBooks.find((book) => String(book.id) === String(current.id));
  const progress = activeBook ? getBookProgress(activeBook) : null;
  const style = activeBook ? getBookStyle(activeBook) : null;
  const unitName = activeBook
    ? current.unitName ||
      ('chapters' in activeBook ? activeBook.chapters[current.unitIndex]?.name : '') ||
      '第一组'
    : '';
  const checkedToday = isCheckedInToday(getCheckinRecords());
  const remaining = progress ? Math.max(0, progress.totalWords - progress.learnedCount) : 0;
  const firstTime = !activeBook && stats.totalLearned === 0 && stats.totalCheckin === 0 && stats.wrongCount === 0;

  const startStudy = () => {
    if (!activeBook) {
      navigate('/vocab/books');
      return;
    }
    navigate('/vocab/study/' + encodeURIComponent(String(activeBook.id)) + '/' + current.unitIndex + '?source=saved');
  };

  return (
    <div className="vocab-page">
      <VocabNav />
      <PageHead
        title="背单词"
        description="按 Unit 推进，完成一组后记一次打卡。"
        actions={
          <button type="button" className="vocab-btn vocab-btn-outline" onClick={() => navigate('/vocab/books')}>
            <BookOpen className="h-4 w-4" />
            选词书
          </button>
        }
      />

      {!firstTime && (
        <div className="vocab-stat-grid">
          <Stat value={stats.totalLearned} label="累计掌握" hint="去重后的单词数" />
          <Stat value={stats.streakDays} label="连续打卡" hint={checkedToday ? '今天已完成' : '今天还没开始'} />
          <Stat value={stats.totalCheckin} label="打卡天数" hint="完成整轮才计数" />
          <Stat value={stats.wrongCount} label="错题本" hint="词义与语境" />
        </div>
      )}

      {firstTime ? (
        <Panel className="vocab-start">
          <div className="vocab-start-copy">
            <p className="vocab-kicker">词书</p>
            <h2 className="vocab-start-title">先选一本词书。</h2>
            <p className="vocab-muted">内置六本，也可以导入自己的单词表。</p>
            <div className="vocab-focus-actions">
              <button type="button" className="vocab-btn vocab-btn-primary" onClick={() => navigate('/vocab/books')}>
                选一本内置词书
                <ArrowRight className="h-4 w-4" />
              </button>
              <button type="button" className="vocab-btn vocab-btn-quiet" onClick={() => navigate('/vocab/settings?tab=books')}>
                <Plus className="h-3.5 w-3.5" />
                导入自己的单词表
              </button>
            </div>
          </div>
        </Panel>
      ) : (
      <div className="vocab-home-grid">
        <Panel className="vocab-book-focus">
          {loading ? (
            <div className="vocab-loading-block">
              <span className="vocab-spinner" />
              <span>正在读取词书</span>
            </div>
          ) : activeBook && style ? (
            <>
              <div className="vocab-book-focus-head">
                <div className="vocab-cover" style={{ background: style.tint, color: style.accent }}>
                  <span>{style.letter}</span>
                </div>
                <div className="min-w-0 flex-1">
                  <p className="vocab-kicker">正在学习</p>
                  <h2 className="vocab-book-name">{activeBook.title}</h2>
                  <p className="vocab-muted">{unitName}</p>
                </div>
                <button type="button" className="vocab-icon-text" onClick={() => navigate('/vocab/books')}>
                  换一本
                  <RefreshCw className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="vocab-progress-readout">
                <div>
                  <span className="vocab-progress-number">{progress?.progress || 0}</span>
                  <span className="vocab-progress-unit">%</span>
                </div>
                <p className="vocab-muted">
                  {remaining > 0 ? remaining + ' 个词还没掌握' : '这本词书已经全部掌握'}
                </p>
              </div>
              <div className="vocab-progress" aria-hidden="true">
                <div className="vocab-progress-fill" style={{ width: (progress?.progress || 0) + '%' }} />
              </div>

              <div className="vocab-focus-actions">
                <button type="button" className="vocab-btn vocab-btn-primary" onClick={startStudy}>
                  {progress?.learnedCount ? '继续学习' : '开始学习'}
                  <ArrowRight className="h-4 w-4" />
                </button>
                <button type="button" className="vocab-btn vocab-btn-quiet" onClick={() => navigate('/vocab/books')}>
                  浏览全部词书
                </button>
              </div>
            </>
          ) : (
            <EmptyState
              title="还没有选词书"
              description="从六本内置词书里挑一本，或者先学自己的单词表。"
              action={
                <button type="button" className="vocab-btn vocab-btn-primary" onClick={() => navigate('/vocab/books')}>
                  去选词书
                  <ArrowRight className="h-4 w-4" />
                </button>
              }
            />
          )}
        </Panel>

        <div className="vocab-side-stack">
          <Panel className="vocab-today-panel">
            <div className="vocab-panel-heading">
              <h2 className="vocab-panel-title">今天</h2>
              <span className={checkedToday ? 'vocab-status is-done' : 'vocab-status'}>
                {checkedToday ? '已打卡' : '未打卡'}
              </span>
            </div>
            <p className="vocab-today-number">{stats.streakDays}<span> 天连续</span></p>
            <p className="vocab-muted">
              {checkedToday ? '今天的学习记录已经保存。' : '完成一整轮浏览、选择、填空后自动打卡。'}
            </p>
            <button type="button" className="vocab-text-link" onClick={() => navigate('/vocab/calendar')}>
              <CalendarDays className="h-3.5 w-3.5" />
              查看打卡记录
            </button>
          </Panel>

          <Panel className="vocab-quick-panel">
            <div className="vocab-panel-heading">
              <h2 className="vocab-panel-title">错题</h2>
              <span className="vocab-count">{stats.wrongCount}</span>
            </div>
            <p className="vocab-muted">做错的词会留在这里，按时间或错误次数排。</p>
            <button type="button" className="vocab-text-link" onClick={() => navigate('/vocab/review')}>
              <ListChecks className="h-3.5 w-3.5" />
              打开错题本
            </button>
          </Panel>
        </div>
      </div>
      )}

      <Modal
        open={Boolean(celebration)}
        title="今日打卡"
        description="这一轮已经学完，记录也保存好了。"
        onClose={() => setCelebration(null)}
        footer={
          <button type="button" className="vocab-btn vocab-btn-primary" onClick={() => setCelebration(null)}>
            知道了
          </button>
        }
      >
        {celebration ? (
          <div className="vocab-celebration">
            <div className="vocab-confetti" aria-hidden="true">
              <span /><span /><span /><span /><span /><span />
            </div>
            <div className="vocab-celebration-line">
              <span className="vocab-celebration-number">{celebration.streakDays}</span>
              <span>天连续打卡</span>
            </div>
            <p className="vocab-muted">累计 {celebration.totalDays} 天</p>
            {celebration.milestoneMsg ? <p className="vocab-milestone">{celebration.milestoneMsg}</p> : null}
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
