import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  BarChart3,
  Loader2,
  MessageCircle,
  Plus,
  RefreshCw,
  Search,
  Star,
  Trash2,
  X,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { PageHeader } from '@/components/ui/page-header';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/toast-context';
import { useAuth } from '@/contexts/AuthContext';
import { useAccountGate } from '@/components/layout/AccountGate';
import { formatRelativeTime } from '@/lib/hubUtils';
import { cn } from '@/lib/utils';
import {
  addForumComment,
  cancelForumRating,
  createForumPost,
  deleteForumPost,
  getForumComments,
  getForumPosts,
  getForumRatings,
  rateForumPost,
  voteForumOption,
  type ForumComment,
  type ForumKind,
  type ForumPost,
  type ForumRating,
  type RatingList,
  type RatingSummary,
} from '@/services/forumApi';
import { getErrorMessage } from '@/services/httpError';

function Stars({ value, size = 13 }: { value: number; size?: number }) {
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`${value} 分`}>
      {[1, 2, 3, 4, 5].map((score) => (
        <Star
          key={score}
          style={{ width: size, height: size }}
          className={score <= Math.round(value) ? 'fill-[color:var(--page-faint,#988e7d)] text-[color:var(--page-faint,#988e7d)]' : 'text-[color:var(--panel-line-strong,#c8c1b5)] dark:text-[#5b5447]'}
        />
      ))}
    </span>
  );
}

export function ForumPage() {
  const { toast } = useToast();
  const { ensureAccount } = useAccountGate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [posts, setPosts] = useState<ForumPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [detail, setDetail] = useState<ForumPost | null>(null);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState(searchParams.get('q') || '');
  const [debouncedQuery, setDebouncedQuery] = useState((searchParams.get('q') || '').trim());
  const postParam = Number(searchParams.get('post') || 0);

  // 关键词防抖，避免每敲一个字都打一次接口
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const value = query.trim();
      setDebouncedQuery(value);
      setSearchParams((current) => {
        const next = new URLSearchParams(current);
        if (value) next.set('q', value);
        else next.delete('q');
        return next;
      }, { replace: true });
    }, 280);
    return () => window.clearTimeout(timer);
    // 只跟随输入变化，不回写 URL 自身
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  const load = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true);
    else setLoading(true);
    try {
      const data = await getForumPosts({ q: debouncedQuery || undefined });
      setPosts(data);
    } catch (error) {
      toast({ title: '论坛加载失败', description: getErrorMessage(error, '请稍后重试。'), variant: 'error' });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [toast, debouncedQuery]);

  useEffect(() => {
    void load();
  }, [load]);

  // 从顶部搜索点进来时，直接打开对应帖子
  useEffect(() => {
    if (!postParam || loading) return;
    const found = posts.find((item) => item.id === postParam);
    if (found) setDetail(found);
  }, [postParam, posts, loading]);

  const closeDetail = () => {
    setDetail(null);
    if (searchParams.has('post')) {
      const next = new URLSearchParams(searchParams);
      next.delete('post');
      setSearchParams(next, { replace: true });
    }
  };

  const handleDelete = async (post: ForumPost) => {
    if (busy) return;
    setBusy(true);
    try {
      await deleteForumPost(post.id);
      toast({ title: '已删除' });
      if (detail?.id === post.id) setDetail(null);
      await load(true);
    } catch (error) {
      toast({ title: '删除失败', description: getErrorMessage(error, '请稍后重试。'), variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const optimisticVote = (post: ForumPost, optionId: number): ForumPost => {
    const previous = post.my_vote;
    if (previous === optionId) return post;
    let total = post.total_votes;
    if (previous === null) total += 1;
    const options = post.options.map((option) => {
      let votes = option.votes;
      if (option.id === optionId) votes += 1;
      if (option.id === previous) votes = Math.max(0, votes - 1);
      return { ...option, votes };
    });
    return { ...post, options, total_votes: total, my_vote: optionId };
  };

  const handleVote = async (post: ForumPost, optionId: number) => {
    if (busy || post.my_vote === optionId) return;
    const optimistic = optimisticVote(post, optionId);
    // 立即更新界面，网络请求在后台进行
    setPosts((current) => current.map((item) => (item.id === post.id ? optimistic : item)));
    setDetail((current) => (current?.id === post.id ? optimistic : current));
    setBusy(true);
    try {
      const updated = await voteForumOption(post.id, optionId);
      setPosts((current) => current.map((item) => (item.id === updated.id ? updated : item)));
      setDetail((current) => (current?.id === updated.id ? updated : current));
    } catch (error) {
      // 失败时回滚
      setPosts((current) => current.map((item) => (item.id === post.id ? post : item)));
      setDetail((current) => (current?.id === post.id ? post : current));
      toast({ title: '投票失败', description: getErrorMessage(error, '请稍后重试。'), variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const applyRating = (updated: ForumPost) => {
    setPosts((current) => current.map((item) => (item.id === updated.id ? updated : item)));
    setDetail((current) => (current?.id === updated.id ? updated : current));
  };

  return (
    <div className="pb-16">
      <PageHeader
        title="自由论坛"
        description="学习生活上的疑惑，可以向学长学姐请教；想留给学弟学妹的建议，也写在这里。"
        actions={
          <>
            <Button
              variant="ghost"
              size="icon"
              className="h-9 w-9"
              onClick={() => void load(true)}
              disabled={refreshing}
              aria-label="刷新"
            >
              <RefreshCw className={cn('h-4 w-4', refreshing && 'animate-spin')} />
            </Button>
            <Button className="h-9 gap-1.5 px-4" onClick={() => { if (ensureAccount()) setCreateOpen(true); }}>
              <Plus className="h-4 w-4" />
              发帖
            </Button>
          </>
        }
      />

      <div className="mt-5 flex items-center gap-3">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[color:var(--page-faint,#a1947f)]" />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索帖子标题、正文或打分对象"
            className="h-9 rounded-md border-[color:var(--panel-line,#e3ded5)] bg-white pl-8 pr-8 text-[12.5px] dark:border-[#322e28] dark:bg-[#1b1915]"
            aria-label="搜索论坛内容"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="清空搜索"
              className="absolute right-1.5 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded text-[color:var(--page-faint,#a1947f)] hover:bg-[color:var(--panel-soft,#f2eee8)] dark:hover:bg-[#26231d]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        {debouncedQuery && !loading && (
          <span className="shrink-0 text-[11.5px] tabular-nums text-[color:var(--page-faint,#918673)] dark:text-[#a99e8b]">
            {posts.length} 条结果
          </span>
        )}
      </div>

      <div className="mt-4">
        {loading ? (
          <div className="space-y-3">
            {Array.from({ length: 5 }).map((_, index) => (
              <div key={index} className="paper-card space-y-3 p-4">
                <div className="shimmer h-4 w-2/5 rounded" />
                <div className="shimmer h-3 w-4/5 rounded" />
                <div className="shimmer h-2.5 w-1/4 rounded" />
              </div>
            ))}
          </div>
        ) : posts.length === 0 ? (
          <div className="paper-card px-5 py-14 text-center">
            <p className="text-[13px] text-[color:var(--page-muted,#716858)] dark:text-[#ada28f]">
              {debouncedQuery ? `没有找到与“${debouncedQuery}”相关的内容。` : '还没有帖子。有想问的、想说的，可以先发一条。'}
            </p>
            {debouncedQuery ? (
              <Button variant="outline" size="sm" className="mt-5" onClick={() => setQuery('')}>
                清空搜索
              </Button>
            ) : (
              <Button variant="outline" size="sm" className="mt-5" onClick={() => { if (ensureAccount()) setCreateOpen(true); }}>
                发一条
              </Button>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {posts.map((post) => (
              <ForumCard
                key={post.id}
                post={post}
                busy={busy}
                onOpen={() => setDetail(post)}
                onVote={(optionId) => void handleVote(post, optionId)}
                onDelete={() => void handleDelete(post)}
              />
            ))}
          </div>
        )}
      </div>

      <CreatePostModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={async () => {
          setCreateOpen(false);
          await load(true);
        }}
      />

      <DetailModal
        post={detail}
        onClose={closeDetail}
        onDeleted={() => {
          closeDetail();
          void load(true);
        }}
        onVote={(post, optionId) => void handleVote(post, optionId)}
        onRatingChange={applyRating}
      />
    </div>
  );
}

function ForumCard({
  post,
  busy,
  onOpen,
  onVote,
  onDelete,
}: {
  post: ForumPost;
  busy: boolean;
  onOpen: () => void;
  onVote: (optionId: number) => void;
  onDelete: () => void;
}) {
  return (
    <article className="paper-card p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <button type="button" onClick={onOpen} className="min-w-0 flex-1 text-left">
          <div className="flex flex-wrap items-center gap-2">
            {post.kind === 'poll' && (
              <span className="inline-flex items-center gap-1 text-[10px] text-[#B4552D] dark:text-[#E08A6F]">
                <BarChart3 className="h-3 w-3" /> 投票
              </span>
            )}
            {post.kind === 'rating' && (
              <span className="inline-flex items-center gap-1 text-[10px] text-[#B4552D] dark:text-[#E08A6F]">
                <Star className="h-3 w-3" /> 打分
              </span>
            )}
          </div>
          <h2 className="mt-2 break-words text-[14px] font-medium leading-6 text-[color:var(--page-ink,#1d1b17)] dark:text-[#f0ece6]">
            {post.title}
          </h2>
          {post.body && (
            <p className="mt-1 line-clamp-2 break-words text-[12px] leading-[1.7] text-[color:var(--page-muted,#7f7564)] dark:text-[#ada28f]">
              {post.body}
            </p>
          )}
        </button>
        {post.mine && (
          <button
            type="button"
            onClick={onDelete}
            disabled={busy}
            className="shrink-0 rounded-md p-1.5 text-[color:var(--page-faint,#a89d8a)] transition-colors hover:bg-[color:var(--panel-soft,#f2f0ec)] hover:text-[#98402F] disabled:opacity-50 dark:hover:bg-[#26231d]"
            aria-label="删除这条内容"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {post.kind === 'poll' && (
        <div className="mt-3 space-y-1.5">
          {post.options.map((option) => {
            const percent = post.total_votes ? Math.round((option.votes / post.total_votes) * 100) : 0;
            const selected = post.my_vote === option.id;
            return (
              <button
                key={option.id}
                type="button"
                onClick={() => onVote(option.id)}
                disabled={busy}
                className={cn(
                  'relative flex w-full items-center justify-between gap-3 overflow-hidden rounded-md border px-3 py-2 text-left text-[12px] transition-colors disabled:opacity-60',
                  selected
                    ? 'border-[#B4552D] text-[#97401F] dark:border-[#E08A6F] dark:text-[#E8A98D]'
                    : 'border-[color:var(--panel-line,#e7e3db)] text-[color:var(--page-ink-secondary,#4a453b)] hover:border-[color:var(--panel-line-hover,#cdc7bc)] dark:border-[#322e28] dark:text-[#d6cfc2]',
                )}
              >
                <span
                  className="absolute inset-y-0 left-0 bg-[color:var(--panel-soft,#efede8)] dark:bg-[#2e2a24]"
                  style={{ width: `${percent}%` }}
                  aria-hidden="true"
                />
                <span className="relative truncate">{option.label}</span>
                <span className="relative shrink-0 tabular-nums text-[11px]">{option.votes} 票 · {percent}%</span>
              </button>
            );
          })}
        </div>
      )}

      {post.kind === 'rating' && post.rating && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-md bg-[color:var(--panel-soft,#f6f5f3)] px-3 py-2 dark:bg-[#201e1a]">
          <Stars value={post.rating.average} />
          <span className="text-[12px] font-medium text-[#97401F] dark:text-[#E8A98D]">
            {post.rating.average || '—'}
          </span>
          <span className="text-[10.5px] text-[color:var(--page-faint,#a1947f)]">{post.rating.count} 人打分</span>
          {post.rating.my_rating !== null && (
            <span className="text-[10.5px] text-[color:var(--page-faint,#918673)]">你打了 {post.rating.my_rating} 分</span>
          )}
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] text-[color:var(--page-faint,#a1947f)]">
        <span>{post.author_name}</span>
        <span>{formatRelativeTime(post.created_at)}</span>
        <button type="button" onClick={onOpen} className="inline-flex items-center gap-1 transition-colors hover:text-[#B4552D] dark:hover:text-[#E08A6F]">
          <MessageCircle className="h-3 w-3" /> {post.comment_count} 条回复
        </button>
      </div>
    </article>
  );
}

function CreatePostModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: () => Promise<void>;
}) {
  const { toast } = useToast();
  const [kind, setKind] = useState<ForumKind>('post');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [options, setOptions] = useState(['', '']);
  const [targetName, setTargetName] = useState('');
  const [anonymous, setAnonymous] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submitting) return;
    if (kind === 'rating' && !targetName.trim()) {
      toast({ title: '请填写打分对象的名字', variant: 'error' });
      setSubmitting(false);
      return;
    }
    setSubmitting(true);
    try {
      await createForumPost({
        kind,
        title: kind === 'rating' ? targetName.trim() : title.trim(),
        body: body.trim(),
        anonymous,
        options: kind === 'poll' ? options.map((item) => item.trim()).filter(Boolean) : undefined,
        target_name: kind === 'rating' ? targetName.trim() : undefined,
      });
      toast({ title: kind === 'poll' ? '投票已发起' : kind === 'rating' ? '打分帖已发起' : '已发布' });
      setTitle('');
      setBody('');
      setOptions(['', '']);
      setTargetName('');
      setAnonymous(false);
      await onCreated();
    } catch (error) {
      toast({ title: '发布失败', description: getErrorMessage(error, '请稍后重试。'), variant: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} label="发布内容" className="max-w-[560px]" showClose={false}>
      <form onSubmit={submit} className="p-5 sm:p-6">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-[17px] font-medium text-[color:var(--page-ink,#1d1b17)] dark:text-[#f0ece6]">发布内容</h2>
          <button type="button" onClick={onClose} className="rounded-md p-1 text-[color:var(--page-faint,#918673)] hover:bg-[color:var(--panel-soft,#f2eee8)]" aria-label="关闭">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 flex gap-2" role="group" aria-label="内容类型">
          {([['post', '普通帖子'], ['poll', '发起投票'], ['rating', '全民打分']] as const).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => setKind(value)}
              className={cn(
                'h-9 rounded-lg border px-4 text-[12px] transition-colors',
                kind === value
                  ? 'border-[#B4552D] bg-[#F4E9E1] text-[#97401F] dark:border-[#E08A6F] dark:bg-[#2C2119] dark:text-[#E8A98D]'
                  : 'border-[color:var(--panel-line,#e3ded5)] text-[color:var(--page-muted,#716858)] hover:border-[color:var(--panel-line-hover,#cdc7bc)] dark:border-[#322e28] dark:text-[#ada28f]',
              )}
            >
              {label}
            </button>
          ))}
        </div>

        {kind === 'rating' && (
          <label className="mt-5 block">
            <span className="text-[10.5px] tracking-[0.04em] text-[color:var(--page-faint,#918673)]">名字</span>
            <Input
              data-autofocus
              value={targetName}
              onChange={(event) => setTargetName(event.target.value)}
              maxLength={80}
              required
              placeholder="要打分的对象"
              className="mt-1.5 h-10 rounded-md border-[color:var(--panel-line,#e3ded5)] bg-white px-3 text-[13px] dark:border-[#322e28] dark:bg-[#1b1915]"
            />
          </label>
        )}

        {kind !== 'rating' && (
          <label className="mt-5 block">
            <span className="text-[10.5px] tracking-[0.04em] text-[color:var(--page-faint,#918673)]">标题</span>
            <Input
              data-autofocus
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              maxLength={180}
              required
              placeholder="一句话说清你想问什么"
              className="mt-1.5 h-10 rounded-md border-[color:var(--panel-line,#e3ded5)] bg-white px-3 text-[13px] dark:border-[#322e28] dark:bg-[#1b1915]"
            />
          </label>
        )}

        <label className="mt-4 block">
          <span className="text-[10.5px] tracking-[0.04em] text-[color:var(--page-faint,#918673)]">
            {kind === 'post' ? '内容' : '补充说明（可选）'}
          </span>
          <Textarea
            value={body}
            onChange={(event) => setBody(event.target.value)}
            maxLength={4000}
            required={kind === 'post'}
            rows={5}
            placeholder={
              kind === 'rating'
                ? '说说你的理由，可以不填'
                : kind === 'poll'
                  ? '补充投票背景，可以不填'
                  : '把问题或建议写具体一些，方便别人回应'
            }
            className="mt-1.5 rounded-md border-[color:var(--panel-line,#e3ded5)] bg-white px-3 py-2 text-[13px] leading-6 dark:border-[#322e28] dark:bg-[#1b1915]"
          />
        </label>

        {kind === 'poll' && (
          <div className="mt-4">
            <span className="text-[10.5px] tracking-[0.04em] text-[color:var(--page-faint,#918673)]">投票选项</span>
            <div className="mt-1.5 space-y-2">
              {options.map((option, index) => (
                <div key={index} className="flex items-center gap-2">
                  <Input
                    value={option}
                    onChange={(event) => setOptions((current) => current.map((item, i) => (i === index ? event.target.value : item)))}
                    maxLength={120}
                    placeholder={`选项 ${index + 1}`}
                    className="h-9 rounded-md border-[color:var(--panel-line,#e3ded5)] bg-white px-3 text-[12.5px] dark:border-[#322e28] dark:bg-[#1b1915]"
                  />
                  {options.length > 2 && (
                    <button
                      type="button"
                      onClick={() => setOptions((current) => current.filter((_, i) => i !== index))}
                      className="shrink-0 rounded-md p-1.5 text-[color:var(--page-faint,#a1947f)] hover:bg-[color:var(--panel-soft,#f2eee8)]"
                      aria-label={`删除选项 ${index + 1}`}
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
            {options.length < 8 && (
              <button
                type="button"
                onClick={() => setOptions((current) => [...current, ''])}
                className="mt-2 text-[11.5px] text-[color:var(--page-muted,#6a6254)] hover:underline dark:text-[#E08A6F]"
              >
                再加一个选项
              </button>
            )}
          </div>
        )}

        <label className="mt-5 flex items-center gap-2 text-[12px] text-[color:var(--page-muted,#716858)] dark:text-[#ada28f]">
          <input
            type="checkbox"
            checked={anonymous}
            onChange={(event) => setAnonymous(event.target.checked)}
            className="h-4 w-4 accent-[#B4552D]"
          />
          匿名发布，不显示名字
        </label>

        <div className="mt-6 flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose} className="rounded-md">
            取消
          </Button>
          <Button type="submit" disabled={submitting} className="px-5">
            {submitting && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
            发布
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function DetailModal({
  post,
  onClose,
  onDeleted,
  onVote,
  onRatingChange,
}: {
  post: ForumPost | null;
  onClose: () => void;
  onDeleted: () => void;
  onVote: (post: ForumPost, optionId: number) => void;
  onRatingChange: (post: ForumPost) => void;
}) {
  const { toast } = useToast();
  const { user } = useAuth();
  const [comments, setComments] = useState<ForumComment[]>([]);
  const [body, setBody] = useState('');
  const [anonymous, setAnonymous] = useState(false);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [ratingList, setRatingList] = useState<RatingList | null>(null);
  const [myScore, setMyScore] = useState<number | null>(null);
  const [ratingAnonymous, setRatingAnonymous] = useState(false);
  const [ratingBusy, setRatingBusy] = useState(false);

  useEffect(() => {
    if (!post) return;
    let active = true;
    setLoading(true);
    getForumComments(post.id)
      .then((data) => { if (active) setComments(data); })
      .catch(() => { if (active) setComments([]); })
      .finally(() => { if (active) setLoading(false); });
    if (post.kind === 'rating') {
      getForumRatings(post.id)
        .then((data) => {
          if (!active) return;
          setRatingList(data);
          setMyScore(data.summary.my_rating);
        })
        .catch(() => { if (active) setRatingList(null); });
    } else {
      setRatingList(null);
      setMyScore(null);
    }
    return () => { active = false; };
  }, [post?.id, post?.kind]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!post || sending || !body.trim()) return;
    const postId = post.id;
    const text = body.trim();
    const pendingId = -Date.now();
    const optimistic: ForumComment = {
      id: pendingId,
      body: text,
      anonymous,
      author_name: anonymous ? '匿名' : (user?.nickname || user?.username || '我'),
      mine: true,
      created_at: new Date().toISOString(),
    };
    // 先显示，网络请求在后台进行
    setComments((current) => [...current, optimistic]);
    setBody('');
    setAnonymous(false);
    setSending(true);
    try {
      const comment = await addForumComment(postId, text, anonymous);
      setComments((current) => current.map((entry) => (entry.id === pendingId ? comment : entry)));
    } catch (error) {
      setComments((current) => current.filter((entry) => entry.id !== pendingId));
      setBody(text);
      toast({ title: '回复发送失败', description: getErrorMessage(error, '请稍后重试。'), variant: 'error' });
    } finally {
      setSending(false);
    }
  };

  const submitRating = async () => {
    if (!post || !myScore || ratingBusy) return;
    const postId = post.id;
    const score = myScore;
    const anonymous = ratingAnonymous;
    const previousRating = post.rating;
    // 立即用乐观数据更新主界面，解除按钮等待
    const optimisticRating: RatingSummary = previousRating
      ? { ...previousRating, my_rating: score }
      : { count: 0, average: score, distribution: {}, my_rating: score };
    onRatingChange({ ...post, rating: optimisticRating });
    setRatingBusy(false);
    toast({ title: '打分已记录' });
    try {
      const updated = await rateForumPost(postId, score, anonymous);
      onRatingChange(updated);
      // 明细在后台静默刷新，不阻塞界面
      void getForumRatings(postId).then(setRatingList).catch(() => undefined);
    } catch (error) {
      onRatingChange({ ...post, rating: previousRating });
      toast({ title: '评分失败', description: getErrorMessage(error, '请稍后重试。'), variant: 'error' });
    }
  };

  const cancelRating = async () => {
    if (!post || ratingBusy) return;
    const postId = post.id;
    const previousRating = post.rating;
    onRatingChange({ ...post, rating: previousRating ? { ...previousRating, my_rating: null } : null });
    setMyScore(null);
    setRatingBusy(false);
    toast({ title: '已取消打分' });
    try {
      const updated = await cancelForumRating(postId);
      onRatingChange(updated);
      void getForumRatings(postId).then(setRatingList).catch(() => undefined);
    } catch (error) {
      onRatingChange({ ...post, rating: previousRating });
      toast({ title: '取消打分失败', description: getErrorMessage(error, '请稍后重试。'), variant: 'error' });
    }
  };

  if (!post) return null;

  return (
    <Modal open onClose={onClose} label="论坛内容" className="max-w-[620px]" showClose={false}>
      <div className="hub-scrollbar max-h-[80vh] overflow-y-auto p-5 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="break-words text-[17px] font-medium leading-7 text-[color:var(--page-ink,#1d1b17)] dark:text-[#f0ece6]">
              {post.title}
            </h2>
            <p className="mt-1 text-[10.5px] text-[color:var(--page-faint,#a1947f)]">
              {post.author_name} · {formatRelativeTime(post.created_at)}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {post.mine && (
              <button
                type="button"
                onClick={() => {
                  if (window.confirm('确定删除这条内容？')) onDeleted();
                }}
                className="rounded-md p-1.5 text-[color:var(--page-faint,#a1947f)] hover:bg-[color:var(--panel-soft,#f2f0ec)] hover:text-[#98402F]"
                aria-label="删除"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
            <button type="button" onClick={onClose} className="rounded-md p-1.5 text-[color:var(--page-faint,#918673)] hover:bg-[color:var(--panel-soft,#f2eee8)]" aria-label="关闭">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {post.body && (
          <p className="mt-4 whitespace-pre-wrap break-words border-b border-[color:var(--panel-line,#eeeae3)] pb-4 text-[13px] leading-7 text-[color:var(--page-ink-secondary,#4a453b)] dark:border-[#2d2a24] dark:text-[#d6cfc2]">
            {post.body}
          </p>
        )}

        {post.kind === 'poll' && (
          <div className="mt-4 space-y-1.5 border-b border-[color:var(--panel-line,#eeeae3)] pb-4 dark:border-[#2d2a24]">
            {post.options.map((option) => {
              const percent = post.total_votes ? Math.round((option.votes / post.total_votes) * 100) : 0;
              const selected = post.my_vote === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => onVote(post, option.id)}
                  className={cn(
                    'relative flex w-full items-center justify-between gap-3 overflow-hidden rounded-md border px-3 py-2.5 text-left text-[12.5px]',
                    selected
                      ? 'border-[#B4552D] text-[#97401F] dark:border-[#E08A6F] dark:text-[#E8A98D]'
                      : 'border-[color:var(--panel-line,#e7e3db)] text-[color:var(--page-ink-secondary,#4a453b)] dark:border-[#322e28] dark:text-[#d6cfc2]',
                  )}
                >
                  <span className="absolute inset-y-0 left-0 bg-[color:var(--panel-soft,#efede8)] dark:bg-[#2e2a24]" style={{ width: `${percent}%` }} aria-hidden="true" />
                  <span className="relative truncate">{option.label}</span>
                  <span className="relative shrink-0 tabular-nums text-[11px]">{option.votes} 票 · {percent}%</span>
                </button>
              );
            })}
            <p className="pt-1 text-[10.5px] text-[color:var(--page-faint,#a1947f)]">共 {post.total_votes} 票。再选一次可以改票。</p>
          </div>
        )}

        {post.kind === 'rating' && (
          <div className="mt-4 border-b border-[color:var(--panel-line,#eeeae3)] pb-4 dark:border-[#2d2a24]">
            <div className="flex flex-wrap items-center gap-2">
              {post.target_type && (
                <span className="rounded-full bg-[color:var(--panel-soft,#f0ece6)] px-2 py-0.5 text-[10px] text-[color:var(--page-muted,#7f7564)] dark:bg-[#26231d] dark:text-[#b4ab9a]">
                  {post.target_type}
                </span>
              )}
              <span className="text-[12px] text-[color:var(--page-muted,#716858)] dark:text-[#ada28f]">{post.target_name}</span>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Stars value={post.rating?.average || 0} size={15} />
              <span className="text-[16px] font-medium text-[#97401F] dark:text-[#E8A98D]">
                {post.rating?.average || '—'}
              </span>
              <span className="text-[10.5px] text-[color:var(--page-faint,#a1947f)]">{post.rating?.count || 0} 人打分</span>
            </div>
            <div className="mt-3 space-y-1">
              {[5, 4, 3, 2, 1].map((score) => {
                const count = ratingList?.summary.distribution[String(score)] || 0;
                const percent = post.rating?.count ? Math.round((count / post.rating.count) * 100) : 0;
                return (
                  <div key={score} className="flex items-center gap-2 text-[10.5px] text-[color:var(--page-faint,#918673)]">
                    <span className="w-8 shrink-0 tabular-nums">{score} 分</span>
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[color:var(--panel-selected,#edebe6)] dark:bg-[#2d2a24]">
                      <div className="h-full rounded-full bg-[color:var(--page-faint,#988e7d)]" style={{ width: `${percent}%` }} />
                    </div>
                    <span className="w-8 shrink-0 text-right tabular-nums">{count}</span>
                  </div>
                );
              })}
            </div>
            <div className="mt-4 rounded-md border border-[color:var(--panel-line,#e7e3db)] p-3 dark:border-[#322e28]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11.5px] text-[color:var(--page-muted,#716858)] dark:text-[#ada28f]">我打分</span>
                {myScore !== null && (
                  <button
                    type="button"
                    onClick={() => void cancelRating()}
                    disabled={ratingBusy}
                    className="text-[10.5px] text-[color:var(--page-faint,#a1947f)] hover:text-[#98402F] disabled:opacity-50"
                  >
                    取消打分
                  </button>
                )}
              </div>
              <div className="mt-2 flex flex-wrap gap-1" role="group" aria-label="选择分数">
                {[1, 2, 3, 4, 5].map((score) => (
                  <button
                    key={score}
                    type="button"
                    onClick={() => setMyScore(score)}
                    disabled={ratingBusy}
                    aria-label={`${score} 分`}
                    className={cn(
                      'h-8 w-9 rounded-md border text-[12px] tabular-nums transition-colors',
                      myScore === score
                        ? 'border-[#B4552D] bg-[#F4E9E1] text-[#97401F] dark:border-[#E08A6F] dark:bg-[#2C2119] dark:text-[#E8A98D]'
                        : 'border-[color:var(--panel-line,#e3ded5)] text-[color:var(--page-muted,#716858)] hover:border-[color:var(--panel-line-hover,#cdc7bc)] dark:border-[#322e28] dark:text-[#ada28f]',
                    )}
                  >
                    {score}
                  </button>
                ))}
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-[11px] text-[color:var(--page-faint,#918673)]">
                  <input
                    type="checkbox"
                    checked={ratingAnonymous}
                    onChange={(event) => setRatingAnonymous(event.target.checked)}
                    className="h-3.5 w-3.5 accent-[#B4552D]"
                  />
                  匿名打分
                </label>
                <Button
                  size="sm"
                  disabled={ratingBusy || !myScore}
                  onClick={() => void submitRating()}
                >
                  {ratingBusy && <Loader2 className="mr-1.5 h-3 w-3 animate-spin" />}
                  {myScore !== null && myScore === post.rating?.my_rating ? '更新打分' : '提交打分'}
                </Button>
              </div>
            </div>
            {ratingList && ratingList.ratings.length > 0 && (
              <div className="mt-3 space-y-1.5">
                {ratingList.ratings.slice(0, 20).map((rating: ForumRating) => (
                  <div key={rating.id} className="flex items-center justify-between gap-2 text-[10.5px] text-[color:var(--page-faint,#a1947f)]">
                    <span>{rating.author_name}{rating.mine ? '（我）' : ''}</span>
                    <span className="tabular-nums text-[#97401F] dark:text-[#E8A98D]">{rating.score} 分</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <section className="mt-5">
          <h3 className="text-[12px] font-medium text-[color:var(--page-muted,#716858)] dark:text-[#ada28f]">回复 {comments.length}</h3>
          {loading ? (
            <div className="mt-3 space-y-2">
              {Array.from({ length: 3 }).map((_, index) => <div key={index} className="shimmer h-3 w-3/4 rounded" />)}
            </div>
          ) : comments.length === 0 ? (
            <p className="mt-3 text-[11.5px] text-[color:var(--page-faint,#a1947f)]">还没有人回复。</p>
          ) : (
            <div className="mt-3 space-y-3">
              {comments.map((comment) => (
                <div key={comment.id} className="border-l-2 border-[color:var(--panel-line,#e7e3db)] pl-3 dark:border-[#322e28]">
                  <div className="flex items-center gap-2 text-[10.5px] text-[color:var(--page-faint,#a1947f)]">
                    <span>{comment.author_name}</span>
                    <span>{formatRelativeTime(comment.created_at)}</span>
                  </div>
                  <p className="mt-1 whitespace-pre-wrap break-words text-[12.5px] leading-6 text-[color:var(--page-ink-secondary,#4a453b)] dark:text-[#d6cfc2]">
                    {comment.body}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>

        <form onSubmit={submit} className="mt-5 border-t border-[color:var(--panel-line,#eeeae3)] pt-4 dark:border-[#2d2a24]">
          <Textarea
            value={body}
            onChange={(event) => setBody(event.target.value)}
            maxLength={1000}
            rows={3}
            placeholder="回复一句"
            className="rounded-md border-[color:var(--panel-line,#e3ded5)] bg-white px-3 py-2 text-[12.5px] dark:border-[#322e28] dark:bg-[#1b1915]"
          />
          <div className="mt-2 flex items-center justify-between gap-3">
            <label className="flex items-center gap-2 text-[11px] text-[color:var(--page-faint,#918673)]">
              <input
                type="checkbox"
                checked={anonymous}
                onChange={(event) => setAnonymous(event.target.checked)}
                className="h-3.5 w-3.5 accent-[#B4552D]"
              />
              匿名回复
            </label>
            <Button type="submit" size="sm" disabled={sending || !body.trim()}>
              {sending && <Loader2 className="mr-1.5 h-3 w-3 animate-spin" />}
              发送
            </Button>
          </div>
        </form>
      </div>
    </Modal>
  );
}
