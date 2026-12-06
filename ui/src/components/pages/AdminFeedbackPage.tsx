import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Archive, ArrowLeft, CheckCheck, Loader2, MessageSquareQuote, RotateCcw, Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/ui/page-header';
import { useToast } from '@/components/ui/toast-context';
import { cn } from '@/lib/utils';
import {
  deleteFeedbackNote,
  getFeedbackNotes,
  updateFeedbackStatus,
  type FeedbackListResponse,
  type FeedbackNote,
  type FeedbackStatus,
} from '@/services/feedbackApi';
import { getErrorMessage, isForbiddenError } from '@/services/httpError';

const FILTERS: Array<{ key: FeedbackStatus | 'all'; label: string }> = [
  { key: 'all', label: '全部' },
  { key: 'new', label: '未读' },
  { key: 'read', label: '已读' },
  { key: 'archived', label: '已归档' },
];

export function AdminFeedbackPage() {
  const { toast } = useToast();
  const [status, setStatus] = useState<FeedbackStatus | 'all'>('new');
  const [data, setData] = useState<FeedbackListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [busyReceipt, setBusyReceipt] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async (page: number, append: boolean) => {
    if (append) setLoadingMore(true);
    else setLoading(true);
    setError('');
    try {
      const response = await getFeedbackNotes({ status, page });
      setData((current) => append && current ? {
        ...response,
        notes: [...current.notes, ...response.notes],
      } : response);
      setForbidden(false);
    } catch (loadError) {
      if (isForbiddenError(loadError)) {
        setForbidden(true);
      } else {
        setError(getErrorMessage(loadError, '意见没有加载出来，请稍后重试。'));
      }
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, [status]);

  useEffect(() => {
    setData(null);
    void load(1, false);
  }, [load]);

  const changeStatus = async (note: FeedbackNote, next: FeedbackStatus) => {
    if (busyReceipt) return;
    setBusyReceipt(note.receipt);
    try {
      const updated = await updateFeedbackStatus(note.receipt, next);
      setData((current) => {
        if (!current) return current;
        const notes = status === 'all'
          ? current.notes.map((item) => item.receipt === updated.receipt ? updated : item)
          : current.notes.filter((item) => item.receipt !== updated.receipt);
        const counts = { ...current.counts };
        if (note.status === 'new') counts.new = Math.max(0, counts.new - 1);
        if (note.status === 'read') counts.read = Math.max(0, counts.read - 1);
        if (note.status === 'archived') counts.archived = Math.max(0, counts.archived - 1);
        if (next === 'new') counts.new += 1;
        if (next === 'read') counts.read += 1;
        if (next === 'archived') counts.archived += 1;
        return { ...current, notes, counts };
      });
      toast({ title: next === 'archived' ? '已归档' : next === 'read' ? '已标为已读' : '已放回未读' });
    } catch (updateError) {
      toast({ title: '没有更新成功', description: getErrorMessage(updateError, '请稍后重试。'), variant: 'error' });
    } finally {
      setBusyReceipt(null);
    }
  };

  const removeNote = async (note: FeedbackNote) => {
    if (busyReceipt) return;
    if (!window.confirm('删除这条意见？删除后无法恢复。')) return;
    setBusyReceipt(note.receipt);
    try {
      await deleteFeedbackNote(note.receipt);
      setData((current) => {
        if (!current) return current;
        const counts = { ...current.counts };
        counts.total = Math.max(0, counts.total - 1);
        if (note.status === 'new') counts.new = Math.max(0, counts.new - 1);
        if (note.status === 'read') counts.read = Math.max(0, counts.read - 1);
        if (note.status === 'archived') counts.archived = Math.max(0, counts.archived - 1);
        return {
          ...current,
          notes: current.notes.filter((item) => item.receipt !== note.receipt),
          counts,
        };
      });
      toast({ title: '意见已删除' });
    } catch (removeError) {
      toast({ title: '没有删除成功', description: getErrorMessage(removeError, '请稍后重试。'), variant: 'error' });
    } finally {
      setBusyReceipt(null);
    }
  };

  if (forbidden) {
    return (
      <div className="mx-auto w-full max-w-[820px] pb-16">
        <PageHeader title="意见共享箱" />
        <div className="mt-6 rounded-xl border border-[color:var(--panel-line,#E8E3DA)] px-5 py-12 text-center dark:border-[#2C2A25]">
          <p className="text-[13px] text-[color:var(--page-muted,#6E675B)] dark:text-[#A9A193]">这个页面只对管理员开放。</p>
          <Button variant="outline" size="sm" className="mt-4" onClick={() => window.history.back()}>返回上一页</Button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-[820px] pb-16">
      <div className="pt-6">
        <Link
          to="/"
          className="inline-flex items-center gap-2 text-[11.5px] text-[#8e836f] transition-colors hover:text-[#3b362e] dark:text-[#988e7c] dark:hover:text-[#dfdad0]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          返回主页
        </Link>
      </div>
      <PageHeader
        title="意见共享箱"
        actions={(
          <span className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[color:var(--panel-line,#E4DED4)] px-3 text-[10.5px] text-[color:var(--page-faint,#8B8579)] dark:border-[#332F27] dark:text-[#A9A193]">
            <MessageSquareQuote className="h-3.5 w-3.5" />
            共 {data?.counts.total ?? 0} 条
          </span>
        )}
      />

      <div className="mt-4 flex flex-wrap items-center gap-1 border-b border-[color:var(--panel-line,#E8E3DA)] pb-2 dark:border-[#2C2A25]">
        {FILTERS.map((filter) => {
          const count = filter.key === 'all' ? data?.counts.total : data?.counts[filter.key];
          return (
            <button
              key={filter.key}
              type="button"
              onClick={() => setStatus(filter.key)}
              aria-pressed={status === filter.key}
              className={cn(
                'rounded-md px-2.5 py-1.5 text-[11.5px] transition-colors',
                status === filter.key
                  ? 'bg-[color:var(--panel-selected,#EFEAE1)] font-medium text-[color:var(--page-ink,#1C1B18)] dark:bg-[#26231D] dark:text-[#F3EDE3]'
                  : 'text-[color:var(--page-faint,#8B8579)] hover:bg-[color:var(--panel-soft,#F3EFE7)] dark:text-[#A9A193] dark:hover:bg-[#242119]',
              )}
            >
              {filter.label}
              <span className="ml-1.5 text-[10px] tabular-nums text-[color:var(--page-faint,#A39C8F)]">{count ?? '—'}</span>
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="mt-4 space-y-2.5">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="shimmer h-28 rounded-xl" />
          ))}
        </div>
      ) : error ? (
        <div className="mt-4 rounded-xl border border-[color:var(--panel-line,#E8E3DA)] px-5 py-10 text-center dark:border-[#2C2A25]">
          <p className="text-[12.5px] text-[color:var(--page-muted,#6E675B)] dark:text-[#A9A193]">{error}</p>
          <Button variant="outline" size="sm" className="mt-3" onClick={() => void load(1, false)}>重新加载</Button>
        </div>
      ) : !data?.notes.length ? (
        <div className="mt-4 rounded-xl border border-dashed border-[color:var(--panel-line-strong,#DCD3C4)] px-5 py-14 text-center dark:border-[#3A352C]">
          <MessageSquareQuote className="mx-auto h-6 w-6 text-[color:var(--page-faint,#B0A695)]" />
          <p className="mt-3 text-[13px] text-[color:var(--page-ink,#2A2722)] dark:text-[#EDE6DA]">
            {status === 'new' ? '没有未读意见。' : '这里还没有意见。'}
          </p>
          <p className="mt-1 text-[11px] text-[color:var(--page-faint,#8B8579)]">同学提交后会匿名出现在这里。</p>
        </div>
      ) : (
        <div className="mt-4 space-y-2.5">
          {data.notes.map((note) => (
            <article
              key={note.receipt}
              className={cn(
                'rounded-xl border bg-white/65 p-4 transition-colors dark:bg-[#1B1915]/50',
                note.status === 'new'
                  ? 'border-[color:var(--panel-line-strong,#E2D6C6)] dark:border-[#3A352C]'
                  : 'border-[color:var(--panel-line,#EDE7DD)] dark:border-[#2C2A25]',
              )}
            >
              <div className="flex flex-wrap items-center gap-2">
                {note.status === 'new' && (
                  <span className="h-1.5 w-1.5 rounded-full bg-[#B4552D]" aria-label="未读" />
                )}
                <span className="text-[10px] tabular-nums text-[color:var(--page-faint,#A39C8F)]">{note.date}</span>
              </div>
              <p className="mt-2.5 whitespace-pre-line text-[12.5px] leading-7 text-[color:var(--page-ink-secondary,#3B362E)] dark:text-[#E4DACB]">
                {note.content}
              </p>
              <div className="mt-3 flex flex-wrap items-center justify-end gap-1.5">
                {note.status !== 'read' && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 gap-1 px-2 text-[10.5px]"
                    disabled={busyReceipt === note.receipt}
                    onClick={() => void changeStatus(note, 'read')}
                  >
                    {busyReceipt === note.receipt ? <Loader2 className="h-3 w-3 animate-spin" /> : <CheckCheck className="h-3 w-3" />}
                    标为已读
                  </Button>
                )}
                {note.status !== 'archived' && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 gap-1 px-2 text-[10.5px]"
                    disabled={busyReceipt === note.receipt}
                    onClick={() => void changeStatus(note, 'archived')}
                  >
                    <Archive className="h-3 w-3" />
                    归档
                  </Button>
                )}
                {note.status !== 'new' && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 gap-1 px-2 text-[10.5px] text-[color:var(--page-faint,#8B8579)]"
                    disabled={busyReceipt === note.receipt}
                    onClick={() => void changeStatus(note, 'new')}
                  >
                    <RotateCcw className="h-3 w-3" />
                    放回未读
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 gap-1 px-2 text-[10.5px] text-[#98402F] hover:bg-[#F7EDE8] dark:text-[#D99A87] dark:hover:bg-[#2A211D]"
                  disabled={busyReceipt === note.receipt}
                  onClick={() => void removeNote(note)}
                >
                  <Trash2 className="h-3 w-3" />
                  删除
                </Button>
              </div>
            </article>
          ))}

          {data.has_more && (
            <div className="pt-1 text-center">
              <Button variant="outline" size="sm" className="gap-1.5" disabled={loadingMore} onClick={() => void load(data.page + 1, true)}>
                {loadingMore && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {loadingMore ? '加载中' : '加载更多'}
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
