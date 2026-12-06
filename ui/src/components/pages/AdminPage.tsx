import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ChevronDown,
  Eye,
  EyeOff,
  FileText,
  Loader2,
  MessageCircle,
  Search,
  ShieldCheck,
  Trash2,
} from 'lucide-react';

import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toast-context';
import { getHubConfig } from '@/lib/hubConfig';
import { formatBytes, formatDate, formatRelativeTime, getInitials } from '@/lib/hubUtils';
import { cn } from '@/lib/utils';
import {
  deleteAdminComment,
  getAdminComments,
  setAdminCommentHidden,
  type AdminComment,
  type AdminCommentStatus,
} from '@/services/adminApi';
import { getErrorMessage, isForbiddenError } from '@/services/httpError';

const FILTERS: Array<{ key: AdminCommentStatus; label: string }> = [
  { key: 'all', label: '全部' },
  { key: 'visible', label: '显示中' },
  { key: 'hidden', label: '已隐藏' },
];

export function AdminPage() {
  const { toast } = useToast();
  const [status, setStatus] = useState<AdminCommentStatus>('all');
  const [query, setQuery] = useState('');
  const [submittedQuery, setSubmittedQuery] = useState('');
  const [comments, setComments] = useState<AdminComment[]>([]);
  const [counts, setCounts] = useState({ total: 0, visible: 0, hidden: 0 });
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [forbidden, setForbidden] = useState(false);

  const load = useCallback(async (targetPage: number, append: boolean) => {
    if (append) setLoadingMore(true);
    else setLoading(true);
    setError('');
    try {
      const data = await getAdminComments({
        status,
        q: submittedQuery || undefined,
        page: targetPage,
        per_page: 20,
      });
      setComments((current) => append ? [...current, ...data.comments] : data.comments);
      setCounts(data.counts);
      setPage(data.page);
      setHasMore(data.has_more);
      setForbidden(false);
    } catch (loadError) {
      if (isForbiddenError(loadError)) {
        setForbidden(true);
      } else {
        setError(getErrorMessage(loadError, '评论加载失败，请重试。'));
      }
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, [status, submittedQuery]);

  useEffect(() => {
    setComments([]);
    setConfirmDeleteId(null);
    void load(1, false);
  }, [load]);

  const handleToggleHidden = async (comment: AdminComment) => {
    if (busyId !== null) return;
    setBusyId(comment.id);
    try {
      const updated = await setAdminCommentHidden(comment.id, !comment.is_hidden);
      setComments((current) => {
        const next = current.map((item) => item.id === updated.id ? updated : item);
        if (status === 'visible' && updated.is_hidden) return next.filter((item) => item.id !== updated.id);
        if (status === 'hidden' && !updated.is_hidden) return next.filter((item) => item.id !== updated.id);
        return next;
      });
      setCounts((current) => ({
        total: current.total,
        visible: current.visible + (updated.is_hidden ? -1 : 1),
        hidden: current.hidden + (updated.is_hidden ? 1 : -1),
      }));
      toast({ title: updated.is_hidden ? '评论已隐藏' : '评论已恢复', variant: 'success' });
    } catch (updateError) {
      toast({ title: '操作失败', description: getErrorMessage(updateError, '请重试。'), variant: 'error' });
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (comment: AdminComment) => {
    if (busyId !== null) return;
    if (confirmDeleteId !== comment.id) {
      setConfirmDeleteId(comment.id);
      return;
    }
    setBusyId(comment.id);
    try {
      await deleteAdminComment(comment.id);
      setComments((current) => current.filter((item) => item.id !== comment.id));
      setCounts((current) => ({
        total: Math.max(0, current.total - 1),
        visible: Math.max(0, current.visible - (comment.is_hidden ? 0 : 1)),
        hidden: Math.max(0, current.hidden - (comment.is_hidden ? 1 : 0)),
      }));
      setConfirmDeleteId(null);
      toast({ title: '评论已删除', variant: 'success' });
    } catch (deleteError) {
      toast({ title: '删除失败', description: getErrorMessage(deleteError, '请重试。'), variant: 'error' });
    } finally {
      setBusyId(null);
    }
  };

  if (forbidden) {
    return (
      <div className="border-t border-[color:var(--panel-line,#e7e3db)] py-24 text-center dark:border-[#2d2a24]">
        <ShieldCheck className="mx-auto h-7 w-7 text-[color:var(--page-faint,#a1947f)]" />
        <h1 className="mt-4 text-[22px] font-semibold text-[color:var(--page-ink,#1d1b17)] dark:text-[#f0ece6]">没有管理员权限</h1>
        <p className="mt-2 text-[12.5px] text-[color:var(--page-faint,#918673)]">当前账号不能查看评论管理。</p>
        <Link to="/" className="mt-6 inline-flex h-9 items-center rounded-md bg-[color:var(--page-ink,#1d1b17)] px-4 text-[12.5px] text-white dark:bg-[#f0ece6] dark:text-[#1d1b17]">
          回主页
        </Link>
      </div>
    );
  }

  return (
    <div className="pb-16">
      <PageHeader
        title="评论管理"
        description="此处列出全站评论，可隐藏或删除不适当的内容。"
        actions={(
          <div className="flex items-center gap-3">
            <a
              href="/admin-console"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-8 items-center rounded-md bg-[color:var(--page-ink,#1d1b17)] px-3 text-[11px] text-white transition-colors hover:bg-[color:var(--page-ink-secondary,#35312a)] dark:bg-[#f0ece6] dark:text-[#1d1b17] dark:hover:bg-[#ded8cb]"
            >
              完整管理后台（新标签页）
            </a>
            <Link
              to="/admin/feedback"
              className="inline-flex h-8 items-center rounded-md border border-[color:var(--panel-line-strong,#dcd5ca)] px-3 text-[11px] text-[color:var(--page-ink-secondary,#5d5649)] transition-colors hover:border-[color:var(--panel-line-hover,#bbb2a3)] hover:bg-[color:var(--panel-soft,#f2f0ec)] dark:border-[#39352d] dark:text-[#d6cfc2] dark:hover:bg-[#221f1b]"
            >
              意见共享箱
            </Link>
            <span className="text-[11.5px] text-[color:var(--page-faint,#918673)]">共 {counts.total} 条，{counts.hidden} 条已隐藏</span>
          </div>
        )}
      />

      <div className="mt-5 flex flex-col gap-3 border-b border-[color:var(--panel-line,#e7e3db)] pb-5 dark:border-[#2d2a24] sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-1.5">
          {FILTERS.map((filter) => (
            <button
              key={filter.key}
              type="button"
              onClick={() => setStatus(filter.key)}
              className={cn(
                'rounded-md px-3 py-1.5 text-[11.5px] transition-colors duration-150',
                status === filter.key
                  ? 'bg-[color:var(--page-ink,#1d1b17)] text-[color:var(--page-canvas,#FCFAF5)] dark:bg-[#f0ece6] dark:text-[#1d1b17]'
                  : 'text-[color:var(--page-muted,#716858)] hover:bg-[color:var(--panel-soft,#f0ece6)] dark:text-[#bdb4a5] dark:hover:bg-[#26231d]',
              )}
            >
              {filter.label}
              <span className={cn('ml-1.5 tabular-nums', status === filter.key ? 'opacity-70' : 'text-[color:var(--page-faint,#a89d8a)]')}>
                {filter.key === 'all' ? counts.total : filter.key === 'visible' ? counts.visible : counts.hidden}
              </span>
            </button>
          ))}
        </div>

        <form
          className="flex min-w-0 items-center gap-2 sm:w-[320px]"
          onSubmit={(event) => {
            event.preventDefault();
            setSubmittedQuery(query.trim());
          }}
        >
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索评论、作者或资料标题"
            className="min-w-0 flex-1"
            aria-label="搜索评论"
          />
          <Button type="submit" variant="outline" size="sm" className="h-9 shrink-0 px-3" aria-label="搜索">
            <Search className="h-3.5 w-3.5" />
          </Button>
        </form>
      </div>

      {loading ? (
        <div className="divide-y divide-[color:var(--panel-line,#ece8e2)] dark:divide-[#2b2721]">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="py-6">
              <div className="flex gap-3">
                <Skeleton className="h-9 w-9 rounded-full" />
                <div className="flex-1 space-y-3">
                  <Skeleton className="h-3 w-32" />
                  <Skeleton className="h-4 w-4/5" />
                  <Skeleton className="h-3 w-52" />
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="py-20 text-center">
          <p className="text-[13px] text-[#8B3A2B]">{error}</p>
          <Button variant="outline" size="sm" className="mt-4" onClick={() => void load(1, false)}>重试</Button>
        </div>
      ) : comments.length === 0 ? (
        <div className="py-24 text-center">
          <MessageCircle className="mx-auto h-7 w-7 text-[color:var(--page-faint,#b9b0a0)]" />
          <p className="mt-4 text-[14px] font-medium text-[color:var(--page-ink-secondary,#3b362e)] dark:text-[#dfdad0]">
            {submittedQuery ? '没有找到匹配的评论' : status === 'hidden' ? '没有隐藏的评论' : '还没有评论'}
          </p>
          <p className="mt-1.5 text-[11.5px] text-[color:var(--page-faint,#a1947f)]">
            {submittedQuery ? '换一个关键词试试。' : '新评论会出现在这里。'}
          </p>
        </div>
      ) : (
        <div className="divide-y divide-[color:var(--panel-line,#ece8e2)] dark:divide-[#2b2721]">
          {comments.map((comment) => {
            const config = getHubConfig(comment.item.module);
            const busy = busyId === comment.id;
            return (
              <article key={comment.id} className="py-6">
                <div className="flex gap-3">
                  <Avatar className="h-9 w-9 shrink-0">
                    <AvatarImage src={comment.author.avatar_url} alt={comment.author.name} />
                    <AvatarFallback className="bg-[color:var(--panel-selected,#eae6e0)] text-[10px] text-[color:var(--page-muted,#6f6657)] dark:bg-[#322e27] dark:text-[#dfdad0]">
                      {getInitials(comment.author.name)}
                    </AvatarFallback>
                  </Avatar>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[color:var(--page-faint,#a1947f)]">
                      <span className="text-[12.5px] font-medium text-[color:var(--page-ink-secondary,#3b362e)] dark:text-[#dfdad0]">{comment.author.name}</span>
                      {comment.author.class_name && <span>{comment.author.class_name}</span>}
                      <span>· {formatRelativeTime(comment.created_at)}</span>
                      {comment.is_hidden && (
                        <span className="rounded-sm bg-[#F4E9E1] px-1.5 py-0.5 text-[10px] text-[#98402F] dark:bg-[#2e2b25] dark:text-[#D99A87]">已隐藏</span>
                      )}
                    </div>

                    <p className="mt-2 whitespace-pre-wrap break-words text-[13.5px] leading-7 text-[color:var(--page-ink-secondary,#4a453b)] dark:text-[#cbc4b9]">{comment.body}</p>

                    {comment.attachments.length > 0 && (
                      <div className="mt-3 flex flex-wrap gap-2">
                        {comment.attachments.map((attachment) => (
                          <a
                            key={attachment.id}
                            href={attachment.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-[color:var(--panel-line-strong,#dbd4c9)] bg-[#FFFFFF] px-2 py-1 text-[10.5px] text-[color:var(--page-muted,#6f6657)] transition-colors hover:border-[color:var(--panel-line-hover,#c4bcae)] dark:border-[#39352d] dark:bg-[#1d1b17] dark:text-[#b8af9f]"
                          >
                            <FileText className="h-3 w-3 shrink-0" />
                            <span className="max-w-[220px] truncate">{attachment.original_name}</span>
                            <span className="shrink-0 text-[color:var(--page-faint,#9e917b)]">{formatBytes(attachment.size)}</span>
                          </a>
                        ))}
                      </div>
                    )}

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] text-[color:var(--page-faint,#a1947f)]">
                        <Link to={`${config.path}?item=${comment.item.id}`} className="inline-flex min-w-0 items-center gap-1 transition-colors hover:text-[#B4552D]">
                          <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: config.accent }} />
                          <span className="truncate">{comment.item.title}</span>
                        </Link>
                        <span>{formatDate(comment.created_at)}</span>
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 gap-1.5 rounded-md px-2 text-[10.5px] text-[color:var(--page-muted,#716858)] dark:text-[#bdb4a5]"
                          onClick={() => void handleToggleHidden(comment)}
                          disabled={busy}
                        >
                          {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : comment.is_hidden ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                          {comment.is_hidden ? '恢复' : '隐藏'}
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className={cn(
                            'h-7 gap-1.5 rounded-md px-2 text-[10.5px] text-[#98402F] hover:bg-[#f2e7e2] hover:text-[#81362a] dark:text-[#D99A87] dark:hover:bg-[#2e2b25]',
                            confirmDeleteId === comment.id && 'bg-[#F4E9E1] dark:bg-[#2e2b25]',
                          )}
                          onClick={() => void handleDelete(comment)}
                          disabled={busy}
                        >
                          <Trash2 className="h-3 w-3" />
                          {confirmDeleteId === comment.id ? '确认删除' : '删除'}
                        </Button>
                      </div>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {!loading && !error && hasMore && (
        <div className="mt-6 flex justify-center">
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5"
            onClick={() => void load(page + 1, true)}
            disabled={loadingMore}
          >
            {loadingMore ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ChevronDown className="h-3.5 w-3.5" />}
            {loadingMore ? '正在加载' : '加载更多'}
          </Button>
        </div>
      )}
    </div>
  );
}
