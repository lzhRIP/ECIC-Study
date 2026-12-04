import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  FileText,
  Heart,
  Loader2,
  MessageCircle,
  Paperclip,
  Send,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';

import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/toast-context';
import { useAuth } from '@/contexts/AuthContext';
import { useAccountGate } from '@/components/layout/AccountGate';
import {
  addHubComment,
  deleteCommentAttachment,
  deleteHubAttachment,
  deleteHubComment,
  deleteHubItem,
  getHubItem,
  toggleHubReaction,
  uploadCommentFiles,
  type HubComment,
  type HubItem,
} from '@/services/hubApi';
import type { HubModuleConfig } from '@/lib/hubConfig';
import { formatBytes, formatDate, formatRelativeTime, getInitials, safeLinkUrl } from '@/lib/hubUtils';
import { cn } from '@/lib/utils';

const META_LABELS: Record<string, string> = {
  subject: '科目',
  grade: '适用年级',
  resource_type: '资料类型',
  coverage: '覆盖范围',
  organizer: '主办方',
  deadline: '截止日期',
  eligibility: '适合年级',
  location: '地点 / 形式',
  level: '难度',
  founder: '负责人',
  activity_date: '活动时间',
  club_status: '当前状态',
  contact: '联系方式',
  skills: '需要技能',
  commitment: '投入时间',
  team_size: '团队规模',
  target: '面向对象',
  year: '年份',
  author_stage: '撰写时阶段',
};

const COMMENT_FILE_ACCEPT = '.pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,.md,.png,.jpg,.jpeg,.gif,.webp,.zip';
const COMMENT_FILE_EXTENSIONS = new Set(COMMENT_FILE_ACCEPT.split(',').map((item) => item.slice(1)));
const MAX_COMMENT_FILES = 5;
const MAX_COMMENT_FILE_BYTES = 20 * 1024 * 1024;

interface PreviewableAttachment {
  id: number;
  original_name: string;
  mime_type: string;
  size: number;
  url?: string;
  preview_url: string;
}

function previewKind(attachment: PreviewableAttachment): 'image' | 'frame' | 'open' {
  const name = attachment.original_name.toLowerCase();
  if (/^image\//.test(attachment.mime_type) && /\.(png|jpe?g|gif|webp)$/.test(name)) return 'image';
  if (/\.(pdf|txt|md)$/.test(name)) return 'frame';
  return 'open';
}

function AttachmentPreview({
  attachment,
  onClose,
  compact = false,
}: {
  attachment: PreviewableAttachment;
  onClose: () => void;
  compact?: boolean;
}) {
  const kind = previewKind(attachment);
  const [loading, setLoading] = useState(kind !== 'open');
  const [slow, setSlow] = useState(false);

  // 大文件在慢网络上要等很久，超过 8 秒给出可操作的提示，而不是一直转圈
  useEffect(() => {
    if (!loading) {
      setSlow(false);
      return;
    }
    const timer = window.setTimeout(() => setSlow(true), 8000);
    return () => window.clearTimeout(timer);
  }, [loading]);

  return (
    <div className={cn('mt-2 overflow-hidden rounded-md border border-[#ded8ce] bg-[#FFFFFF] dark:border-[#39352d] dark:bg-[#1d1b17]', compact ? 'p-2' : 'p-3')}>
      <div className="mb-2 flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-[11px] text-[#6f6657] dark:text-[#c6bfb2]">{attachment.original_name}</span>
        <a
          href={attachment.preview_url}
          target="_blank"
          rel="noopener noreferrer"
          className="shrink-0 rounded px-1.5 py-0.5 text-[11px] text-[#98402F] hover:bg-[#F4E9E1] dark:text-[#c6beb1] dark:hover:bg-[#2e2b25]"
        >
          新窗口打开
        </a>
        {attachment.url && (
          <a
            href={attachment.url}
            download={attachment.original_name}
            className="shrink-0 rounded px-1.5 py-0.5 text-[11px] text-[#6f6657] hover:bg-[#eeeae3] dark:text-[#c6bfb2] dark:hover:bg-[#292620]"
          >
            下载
          </a>
        )}
        <button type="button" onClick={onClose} aria-label="关闭预览" className="shrink-0 rounded p-0.5 text-[#9e917b] hover:bg-[#F4E9E1] hover:text-[#98402F] dark:hover:bg-[#2e2b25]">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      {kind === 'image' && (
        <img
          src={attachment.preview_url}
          alt={attachment.original_name}
          onLoad={() => setLoading(false)}
          className="mx-auto max-h-[60vh] w-auto max-w-full rounded object-contain"
        />
      )}
      {kind === 'frame' && (
        <div className="relative overflow-hidden rounded bg-white">
          {loading && (
            <div className="absolute inset-0 z-10 grid place-items-center bg-[#FFFFFF]/95 px-6 text-center dark:bg-[#1d1b17]/95">
              <span className="inline-flex flex-col items-center gap-2 text-[11.5px] text-[#918673] dark:text-[#aea391]">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>正在打开预览{attachment.size ? ` · ${formatBytes(attachment.size)}` : ''}</span>
                {slow && (
                  <span className="max-w-[260px] leading-5 text-[10.5px] text-[#a89d8a]">
                    文件较大或网络较慢，加载可能需要一些时间。也可使用「新窗口打开」。
                  </span>
                )}
              </span>
            </div>
          )}
          <iframe
            src={`${attachment.preview_url}#view=FitH`}
            title={attachment.original_name}
            onLoad={() => setLoading(false)}
            className="h-[60vh] w-full border-0 bg-white"
          />
        </div>
      )}
      {kind === 'open' && (
        <p className="py-6 text-center text-[12px] text-[#918673] dark:text-[#aea391]">
          该格式不支持内嵌预览，可使用「新窗口打开」或下载至本地查看。
        </p>
      )}
    </div>
  );
}

interface HubDetailModalProps {
  open: boolean;
  itemId: number | null;
  config: HubModuleConfig;
  onClose: () => void;
  onChanged: () => void;
  onItemPatch: (id: number, patch: Partial<HubItem>) => void;
  onEdit: (item: HubItem) => void;
}

export function HubDetailModal({
  open,
  itemId,
  config,
  onClose,
  onChanged,
  onItemPatch,
  onEdit,
}: HubDetailModalProps) {
  const { toast } = useToast();
  const { status, user } = useAuth();
  const { ensureAccount } = useAccountGate();
  const [item, setItem] = useState<HubItem | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [commentBody, setCommentBody] = useState('');
  const [commenting, setCommenting] = useState(false);
  const [commentFiles, setCommentFiles] = useState<File[]>([]);
  const [uploadingCommentFiles, setUploadingCommentFiles] = useState(false);
  const commentFileRef = useRef<HTMLInputElement | null>(null);
  const [reacting, setReacting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [previewKey, setPreviewKey] = useState<string | null>(null);

  const requireAuth = () => ensureAccount();

  const loadItem = useCallback(async () => {
    if (!itemId) return;
    setLoading(true);
    setError('');
    setPreviewKey(null);
    try {
      const data = await getHubItem(itemId);
      setItem(data);
    } catch (loadError) {
      console.error('获取内容详情失败:', loadError);
      setError('内容加载失败，请重试。');
    } finally {
      setLoading(false);
    }
  }, [itemId]);

  useEffect(() => {
    if (!open || !itemId) {
      setItem(null);
      return;
    }
    setCommentBody('');
    setCommentFiles([]);
    setConfirmDelete(false);
    loadItem();
  }, [open, itemId, loadItem]);

  const handleReaction = async (reactionType: 'like' | 'favorite') => {
    if (!item || reacting || !requireAuth()) return;
    const wasActive = reactionType === 'like' ? item.liked : item.favorited;
    const previous = item;
    const optimistic = reactionType === 'like'
      ? { liked: !wasActive, likes: Math.max(0, previous.likes + (wasActive ? -1 : 1)) }
      : { favorited: !wasActive, favorites: Math.max(0, previous.favorites + (wasActive ? -1 : 1)) };

    // 先更新界面，网络请求在后台进行
    setItem((current) => current ? { ...current, ...optimistic } : current);
    setReacting(true);
    try {
      const result = await toggleHubReaction(item.id, reactionType);
      setItem((current) => current ? {
        ...current,
        likes: result.likes,
        favorites: result.favorites,
        liked: result.liked,
        favorited: result.favorited,
      } : current);
      onItemPatch(item.id, result);
    } catch (reactionError) {
      // 失败时回滚，不影响用户理解
      setItem((current) => current ? {
        ...current,
        likes: previous.likes,
        favorites: previous.favorites,
        liked: previous.liked,
        favorited: previous.favorited,
      } : current);
      console.error('互动失败:', reactionError);
      toast({ title: '操作失败', description: '请重试。', variant: 'error' });
    } finally {
      setReacting(false);
    }
  };

  const handleComment = async () => {
    if (!item || commenting || !requireAuth()) return;
    const body = commentBody.trim() || (commentFiles.length ? '附件分享' : '');
    if (!body) return;
    const itemId = item.id;
    const pendingFiles = commentFiles;
    setCommenting(true);
    // 评论先乐观插入，网络请求在后台进行
    const optimisticId = -Date.now();
    const optimisticComment: HubComment = {
      id: optimisticId,
      body,
      author: {
        id: user?.id || 0,
        username: user?.username || '',
        name: user?.real_name || user?.nickname || '我',
        nickname: user?.nickname || user?.username || '我',
        role: user?.role || 'student',
        class_name: '',
        avatar_url: user?.avatar_url || '',
      },
      created_at: new Date().toISOString(),
      can_delete: false,
      attachments: pendingFiles.map((file, index) => ({
        id: optimisticId - index - 1,
        original_name: file.name,
        mime_type: file.type || 'application/octet-stream',
        size: file.size,
        url: '',
        preview_url: '',
      })),
    };
    setItem((current) => current ? {
      ...current,
      comments: [...(current.comments || []), optimisticComment],
      comments_count: current.comments_count + 1,
    } : current);
    onItemPatch(itemId, { comments_count: item.comments_count + 1 });
    setCommentBody('');
    setCommentFiles([]);
    try {
      let comment: HubComment = await addHubComment(itemId, body);
      if (pendingFiles.length) {
        try {
          const attachments = await uploadCommentFiles(comment.id, pendingFiles);
          comment = { ...comment, attachments };
        } catch (uploadError) {
          console.error('评论附件上传失败:', uploadError);
          toast({ title: '评论已发布，附件上传失败', description: '评论已保存，附件可稍后单独上传。', variant: 'error' });
        }
      }
      setItem((current) => current ? {
        ...current,
        comments: (current.comments || []).map((entry) => entry.id === optimisticId ? comment : entry),
      } : current);
    } catch (commentError) {
      setItem((current) => current ? {
        ...current,
        comments: (current.comments || []).filter((entry) => entry.id !== optimisticId),
        comments_count: Math.max(0, current.comments_count - 1),
      } : current);
      onItemPatch(itemId, { comments_count: item.comments_count });
      console.error('评论失败:', commentError);
      toast({ title: '评论失败', description: '请重试。', variant: 'error' });
    } finally {
      setCommenting(false);
      setUploadingCommentFiles(false);
    }
  };

  const handleDeleteCommentAttachment = async (commentId: number, attachmentId: number) => {
    try {
      await deleteCommentAttachment(attachmentId);
      setItem((current) => current ? {
        ...current,
        comments: (current.comments || []).map((comment) => comment.id === commentId
          ? { ...comment, attachments: (comment.attachments || []).filter((attachment) => attachment.id !== attachmentId) }
          : comment),
      } : current);
    } catch (deleteError) {
      console.error('删除评论附件失败:', deleteError);
      toast({ title: '删除失败', description: '请稍后重试。', variant: 'error' });
    }
  };

  const handleCommentFilesPicked = (files: FileList | null) => {
    if (!files) return;
    const picked = Array.from(files);
    const accepted: File[] = [];
    let invalid = 0;
    picked.forEach((file) => {
      const extension = file.name.includes('.') ? file.name.split('.').pop()?.toLowerCase() || '' : '';
      if (!COMMENT_FILE_EXTENSIONS.has(extension) || file.size <= 0 || file.size > MAX_COMMENT_FILE_BYTES) {
        invalid += 1;
        return;
      }
      accepted.push(file);
    });
    const room = Math.max(0, MAX_COMMENT_FILES - commentFiles.length);
    const overflow = Math.max(0, accepted.length - room);
    setCommentFiles([...commentFiles, ...accepted.slice(0, room)]);
    if (invalid > 0) {
      toast({ title: '部分文件未添加', description: '支持文档、图片、文本与 ZIP，单个文件不超过 20 MB。', variant: 'error' });
    } else if (overflow > 0) {
      toast({ title: '每条评论最多 5 个附件', description: '请保留最重要的文件。', variant: 'error' });
    }
    if (commentFileRef.current) commentFileRef.current.value = '';
  };

  const handleDeleteComment = async (commentId: number) => {
    if (!item) return;
    try {
      await deleteHubComment(commentId);
      setItem((current) => current ? {
        ...current,
        comments: (current.comments || []).filter((comment) => comment.id !== commentId),
        comments_count: Math.max(0, current.comments_count - 1),
      } : current);
      onChanged();
    } catch (deleteError) {
      console.error('删除评论失败:', deleteError);
      toast({ title: '删除失败', description: '请重试。', variant: 'error' });
    }
  };

  const handleDeleteAttachment = async (attachmentId: number) => {
    if (!item) return;
    try {
      await deleteHubAttachment(attachmentId);
      setItem((current) => current ? {
        ...current,
        attachments: (current.attachments || []).filter((attachment) => attachment.id !== attachmentId),
        attachments_count: Math.max(0, current.attachments_count - 1),
      } : current);
      onChanged();
    } catch (deleteError) {
      console.error('删除附件失败:', deleteError);
      toast({ title: '附件删除失败', description: '请重试。', variant: 'error' });
    }
  };

  const handleDeleteItem = async () => {
    if (!item || deleting) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setDeleting(true);
    try {
      await deleteHubItem(item.id);
      toast({ title: '内容已删除', variant: 'success' });
      onChanged();
      onClose();
    } catch (deleteError) {
      console.error('删除内容失败:', deleteError);
      toast({ title: '删除失败', description: '请重试。', variant: 'error' });
    } finally {
      setDeleting(false);
    }
  };

  const metadataEntries = Object.entries(item?.metadata || {}).filter(([key, value]) => META_LABELS[key] && value);
  const Icon = config.icon;
  const linkUrl = safeLinkUrl(item?.link_url);

  return (
    <Modal open={open} onClose={onClose} className="max-w-4xl" label={item?.title || '内容详情'}>
      {loading ? (
        <div className="space-y-6 p-8">
          <Skeleton className="h-8 w-2/3" />
          <Skeleton className="h-4 w-1/3" />
          <Skeleton className="h-40 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : error || !item ? (
        <div className="flex min-h-[320px] flex-col items-center justify-center p-8 text-center">
          <p className="text-[16px] font-semibold text-[#171512] dark:text-[#edebe6]">{error || '内容不存在'}</p>
          <div className="mt-4 flex items-center gap-2">
            {error && <Button variant="outline" onClick={loadItem}>重试</Button>}
            <Button variant="ghost" onClick={onClose}>关闭</Button>
          </div>
        </div>
      ) : (
        <div className="flex max-h-[88vh] flex-col">
          <div className="shrink-0 border-b border-[#e8e4dd] bg-[#FFFFFF] px-6 pb-6 pt-7 dark:border-[#2c2923] dark:bg-[#1d1b17] sm:px-8">
            <div className="pr-10">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#a39783]">
                <span className={cn("inline-flex items-center gap-1", config.text)}>
                  <Icon className="h-3 w-3" />
                  {config.shortTitle}
                </span>
                {item.is_pinned && <span className="text-[#696153] dark:text-[#bbb3a4]">推荐</span>}
              </div>
              <h2 className="mt-3 text-[25px] font-semibold leading-[1.28] tracking-[-0.02em] text-[#171512] dark:text-[#edebe6] sm:text-[29px]">
                {item.title}
              </h2>
              <p className="mt-3 max-w-3xl text-[13px] leading-6 text-[#564f44] dark:text-[#cbc4b9]">{item.summary}</p>
              <div className="mt-4 flex flex-wrap items-center gap-3 text-[11px] text-[#9e917b] dark:text-[#aea391]">
                <span className="inline-flex items-center gap-2">
                  <Avatar className="h-7 w-7">
                    <AvatarImage src={item.author.avatar_url} alt={item.author.name} />
                    <AvatarFallback className="bg-[#eae6e0] text-[10px] text-[#6f6657] dark:bg-[#322e27] dark:text-[#dfdad0]">{getInitials(item.author.name)}</AvatarFallback>
                  </Avatar>
                  {item.author.name}
                </span>
                <span>{item.author.class_name || 'ECIC'}</span>
                <span>更新于 {formatRelativeTime(item.updated_at)}</span>
                <span className="inline-flex items-center gap-1"><Eye className="h-3.5 w-3.5" />{item.views}</span>
              </div>
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-6 sm:px-8">
            <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_240px]">
              <div className="min-w-0 space-y-6">
                <div>
                  <p className="whitespace-pre-wrap break-words text-[15px] leading-8 text-[#4a453b] dark:text-[#dfdad0]">
                    {item.body || item.summary}
                  </p>
                </div>

                {item.tags.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {item.tags.map((tag) => (
                      <span key={tag} className="rounded-sm bg-[#f4f2ed] px-3 py-1 text-[11px] text-[#8e836f] dark:bg-[#25221d] dark:text-[#aea391]">#{tag}</span>
                    ))}
                  </div>
                )}

                {linkUrl && (
                  <a
                    href={linkUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={cn('inline-flex items-center gap-2 rounded-md border border-[#e2ddd4] bg-[#FFFFFF] px-4 py-2.5 text-sm font-medium text-[#4a453b] transition hover:bg-[#f6f4f1] dark:border-[#39352d] dark:bg-[#25221d] dark:text-[#dfdad0]', config.text)}
                  >
                    <ExternalLink className="h-4 w-4" /> 打开资料链接
                  </a>
                )}

                {item.attachments && item.attachments.length > 0 && (
                  <section>
                    <h3 className="mb-3 flex items-center gap-2 text-[13px] font-medium text-[#171512] dark:text-[#edebe6]">
                      <Paperclip className="h-4 w-4" /> 附件（{item.attachments.length}）
                    </h3>
                    <div className="space-y-2">
                      {item.attachments.map((attachment) => {
                        const key = `main-${attachment.id}`;
                        const previewing = previewKey === key;
                        return (
                          <div key={attachment.id}>
                            <div className="group flex items-center gap-3 rounded-md border border-[#ded8ce] bg-[#f0ece6] px-4 py-3 transition hover:border-[#d3cec4] dark:border-[#2c2923] dark:bg-[#23201b] dark:hover:border-[#39352d]">
                              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-md bg-[#FFFFFF] text-[#8e836f]  dark:bg-[#1d1b17] dark:text-[#cbc4b9]">
                                <FileText className="h-5 w-5" />
                              </div>
                              <button type="button" onClick={() => setPreviewKey(previewing ? null : key)} className="min-w-0 flex-1 text-left" title="预览附件">
                                <p className="truncate text-sm font-semibold text-[#3b362e] dark:text-[#dfdad0]">{attachment.original_name}</p>
                                <p className="text-[11px] text-[#9e917b] dark:text-[#928775]">{formatBytes(attachment.size)}</p>
                              </button>
                              <button type="button" onClick={() => setPreviewKey(previewing ? null : key)} className="rounded-sm p-2 text-[#8e836f] transition hover:bg-[#FFFFFF] hover:text-[#171512] dark:hover:bg-[#292620] dark:hover:text-white" title={previewing ? '收起预览' : '预览附件'}>
                                <Eye className="h-4 w-4" />
                              </button>
                              <a
                                href={attachment.url}
                                download={attachment.original_name}
                                onClick={() => toast({ title: '已开始下载', description: attachment.original_name })}
                                className="rounded-sm p-2 text-[#8e836f] transition hover:bg-[#FFFFFF] hover:text-[#171512] dark:hover:bg-[#292620] dark:hover:text-white"
                                title="下载附件"
                              >
                                <Download className="h-4 w-4" />
                              </a>
                              {item.can_manage && (
                                <button type="button" onClick={() => handleDeleteAttachment(attachment.id)} className="rounded-sm p-2 text-[#9e917b] transition hover:bg-[#F4E9E1] hover:text-[#98402F] dark:hover:bg-[#2e2b25]" title="删除附件">
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              )}
                            </div>
                            {previewing && <AttachmentPreview attachment={attachment} onClose={() => setPreviewKey(null)} />}
                          </div>
                        );
                      })}
                    </div>
                  </section>
                )}

                <section>
                  <h3 className="mb-3 flex items-center gap-2 text-[13px] font-medium text-[#171512] dark:text-[#edebe6]">
                    <MessageCircle className="h-4 w-4" /> 讨论（{item.comments_count}）
                  </h3>
                  <div className="space-y-3">
                    {(item.comments || []).length > 0 ? item.comments?.map((comment) => (
                      <div key={comment.id} className="flex gap-3 rounded-md bg-[#f1efea] p-3 dark:bg-[#23201b]">
                        <Avatar className="h-8 w-8 shrink-0">
                          <AvatarImage src={comment.author.avatar_url} alt={comment.author.name} />
                          <AvatarFallback className="bg-[#e8e4dd] text-[10px] text-[#564f44] dark:bg-[#39352d] dark:text-[#dfdad0]">{getInitials(comment.author.name)}</AvatarFallback>
                        </Avatar>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-semibold text-[#3b362e] dark:text-[#dfdad0]">{comment.author.name} <span className="font-normal text-[#9e917b]">· {formatRelativeTime(comment.created_at)}</span></p>
                            {comment.can_delete && (
                              <button type="button" onClick={() => handleDeleteComment(comment.id)} className="rounded-sm p-1 text-[#aea391] transition hover:bg-[#F4E9E1] hover:text-[#98402F] dark:hover:bg-[#2e2b25]">
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                          <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-[#564f44] dark:text-[#cbc4b9]">{comment.body}</p>
                          {(comment.attachments || []).length > 0 && (
                            <div className="mt-2">
                              <div className="flex flex-wrap gap-1.5">
                                {comment.attachments?.map((attachment) => {
                                  const key = `comment-${attachment.id}`;
                                  const previewing = previewKey === key;
                                  return (
                                    <span key={attachment.id} className="group inline-flex max-w-full items-center gap-1 rounded-md border border-[#dbd4c9] bg-[#FFFFFF] pl-2 pr-1 py-1 dark:border-[#39352d] dark:bg-[#1d1b17]">
                                      <button
                                        type="button"
                                        onClick={() => setPreviewKey(previewing ? null : key)}
                                        className="inline-flex min-w-0 items-center gap-1.5 text-[11px] text-[#4a453b] transition-colors hover:text-[#98402F] dark:text-[#dfdad0] dark:hover:text-[#c6beb1]"
                                        title={previewing ? '收起预览' : '预览附件'}
                                      >
                                        <Paperclip className="h-3 w-3 shrink-0" />
                                        <span className="truncate">{attachment.original_name}</span>
                                        <span className="shrink-0 text-[10px] text-[#9e917b]">{formatBytes(attachment.size)}</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setPreviewKey(previewing ? null : key)}
                                        className="rounded p-0.5 text-[#aea391] transition-colors hover:bg-[#F4E9E1] hover:text-[#98402F] dark:hover:bg-[#2e2b25]"
                                        aria-label="预览附件"
                                      >
                                        <Eye className="h-3 w-3" />
                                      </button>
                                      {comment.can_delete && (
                                        <button
                                          type="button"
                                          onClick={() => handleDeleteCommentAttachment(comment.id, attachment.id)}
                                          className="rounded p-0.5 text-[#aea391] transition-colors hover:bg-[#F4E9E1] hover:text-[#98402F] dark:hover:bg-[#2e2b25]"
                                          aria-label="删除附件"
                                        >
                                          <X className="h-3 w-3" />
                                        </button>
                                      )}
                                    </span>
                                  );
                                })}
                              </div>
                              {comment.attachments?.filter((attachment) => previewKey === `comment-${attachment.id}`).map((attachment) => (
                                <AttachmentPreview
                                  key={attachment.id}
                                  attachment={attachment}
                                  onClose={() => setPreviewKey(null)}
                                  compact
                                />
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    )) : (
                      <p className="rounded-md border border-dashed border-[#ded8ce] px-4 py-6 text-center text-sm text-[#9e917b] dark:border-[#2c2923] dark:text-[#928775]">暂无评论。</p>
                    )}
                  </div>
                  <div className="mt-3">
                    {status !== 'loading' ? (
                      <>
                    <div className="flex gap-2">
                      <Textarea
                        value={commentBody}
                        onChange={(event) => setCommentBody(event.target.value)}
                        placeholder="添加评论或补充说明…"
                        className="min-h-[72px] rounded-md"
                        onKeyDown={(event) => {
                          if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') handleComment();
                        }}
                      />
                      <Button
                        size="icon"
                        className="h-11 w-11 shrink-0 self-end rounded-md"
                        onClick={handleComment}
                        disabled={commenting || (!commentBody.trim() && commentFiles.length === 0)}
                      >
                        {commenting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                      </Button>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <input
                        ref={commentFileRef}
                        type="file"
                        multiple
                        accept={COMMENT_FILE_ACCEPT}
                        className="hidden"
                        onChange={(event) => handleCommentFilesPicked(event.target.files)}
                      />
                      <button
                        type="button"
                        onClick={() => commentFileRef.current?.click()}
                        disabled={commentFiles.length >= MAX_COMMENT_FILES || commenting || uploadingCommentFiles}
                        className="inline-flex items-center gap-1.5 rounded-md border border-[#d3cec4] px-2.5 py-1.5 text-[11px] text-[#6f6657] transition-colors duration-300 hover:border-[#8e836f] hover:text-[#3b362e] dark:border-[#39352d] dark:text-[#aea391] dark:hover:text-[#dfdad0]"
                      >
                        <Paperclip className="h-3.5 w-3.5" />
                        添加附件
                      </button>
                      {commentFiles.map((file, index) => (
                        <span key={`${file.name}-${index}`} className="inline-flex max-w-full items-center gap-1 rounded-md bg-[#ede8e0] pl-2 pr-1 py-1 text-[10.5px] text-[#6f6657] dark:bg-[#292620] dark:text-[#b8af9f]">
                          <span className="max-w-[180px] truncate">{file.name}</span>
                          <span className="shrink-0 text-[9.5px] text-[#9e917b]">{formatBytes(file.size)}</span>
                          <button
                            type="button"
                            onClick={() => setCommentFiles((current) => current.filter((_, fileIndex) => fileIndex !== index))}
                            className="rounded p-0.5 text-[#9e917b] transition-colors hover:text-[#98402F]"
                            aria-label={`移除 ${file.name}`}
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </span>
                      ))}
                      <span className="text-[10px] text-[#a39783]">最多 5 个，单个文件不超过 20 MB</span>
                      {uploadingCommentFiles && (
                        <span className="inline-flex items-center gap-1 text-[10.5px] text-[#9e917b]">
                          <Loader2 className="h-3 w-3 animate-spin" /> 正在上传
                        </span>
                      )}
                    </div>
                      </>
                    ) : (
                      <div className="rounded-md border border-dashed border-[#d3cec4] px-4 py-4 text-[12px] leading-6 text-[#8e836f] dark:border-[#39352d] dark:text-[#aea391]">
                        正在连接…
                      </div>
                    )}
                  </div>
                </section>
              </div>

              <aside className="space-y-4">
                <div className="rounded-md border border-[#e9e4dd] bg-[#FFFFFF] p-4 dark:border-[#2c2923] dark:bg-[#23201b]">
                  <h3 className="text-[11px] font-medium text-[#9e917b]">信息卡</h3>
                  <dl className="mt-3 space-y-3">
                    {metadataEntries.map(([key, value]) => (
                      <div key={key}>
                        <dt className="text-[11px] text-[#9e917b]">{META_LABELS[key]}</dt>
                        <dd className="mt-0.5 break-words text-xs font-medium leading-5 text-[#4a453b] dark:text-[#dfdad0]">{value}</dd>
                      </div>
                    ))}
                    <div>
                      <dt className="text-[11px] text-[#9e917b]">发布时间</dt>
                      <dd className="mt-0.5 text-xs font-medium text-[#4a453b] dark:text-[#dfdad0]">{formatDate(item.created_at)}</dd>
                    </div>
                  </dl>
                </div>

                <div className="flex gap-2">
                  <Button variant="outline" className={cn('flex-1 gap-1.5 rounded-md', item.liked && 'border-[#d8d1c5] bg-[#F4E9E1] text-[#98402F] dark:border-[#443f36] dark:bg-[#2e2b25] dark:text-[#D99A87]')} onClick={() => handleReaction('like')} disabled={reacting}>
                    <Heart className={cn('h-4 w-4', item.liked && 'fill-current')} /> {item.likes}
                  </Button>
                  <Button variant="outline" className={cn('flex-1 gap-1.5 rounded-md', item.favorited && 'border-[#d2cdc3] bg-[#ede8e0] text-[#696153] dark:border-[#423c33] dark:bg-[#2c2923] dark:text-[#bbb3a4]')} onClick={() => handleReaction('favorite')} disabled={reacting}>
                    <Bookmark className={cn('h-4 w-4', item.favorited && 'fill-current')} /> {item.favorites}
                  </Button>
                </div>

                {item.can_manage && (
                  <div className="space-y-2 rounded-md border border-[#e9e4dd] p-2 dark:border-[#2c2923]">
                    <Button variant="ghost" className="w-full justify-start gap-2 rounded-md" onClick={() => onEdit(item)}>
                      <Edit3 className="h-4 w-4" /> 编辑内容
                    </Button>
                    <Button
                      variant="ghost"
                      className={cn('w-full justify-start gap-2 rounded-md text-[#98402F] hover:bg-[#F4E9E1] hover:text-rose-700 dark:text-rose-300 dark:hover:bg-[#2e2b25]', confirmDelete && 'bg-[#F4E9E1] dark:bg-rose-950/40')}
                      onClick={handleDeleteItem}
                      disabled={deleting}
                    >
                      {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                      {confirmDelete ? '再点一次确认删除' : '删除内容'}
                    </Button>
                  </div>
                )}

                {item.can_manage && (
                  <p className="flex items-start gap-2 px-1 text-[11px] leading-5 text-[#9e917b] dark:text-[#928775]">
                    <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    你是发布者，能改内容，也能管附件。
                  </p>
                )}
              </aside>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}


