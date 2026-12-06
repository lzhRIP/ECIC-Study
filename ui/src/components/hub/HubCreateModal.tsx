import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { FilePlus2, Loader2, Paperclip, Save, X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { SimpleSelect } from '@/components/ui/simple-select';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/toast-context';
import type { HubItem, HubModule, HubItemPayload } from '@/services/hubApi';
import { hubCollection } from '@/lib/hubCollectionClient';
import { getErrorMessage } from '@/services/httpError';
import type { HubModuleConfig } from '@/lib/hubConfig';

interface FieldConfig {
  key: string;
  label: string;
  placeholder?: string;
  type?: 'text' | 'date' | 'select';
  options?: string[];
}

const MODULE_FIELDS: Record<HubModule, FieldConfig[]> = {
  course: [
    { key: 'subject', label: '科目', placeholder: '如 AP 微积分 BC' },
    { key: 'grade', label: '适用年级', type: 'select', options: ['G10', 'G11', 'G12', 'G10-G12', '通用'] },
    { key: 'resource_type', label: '资料类型', type: 'select', options: ['复习笔记', '讲课整理', '练习题', '答题框架', '写作模板', '其他'] },
    { key: 'coverage', label: '覆盖范围', placeholder: '如 极限 / 导数 / 积分' },
  ],
  competition: [
    { key: 'organizer', label: '主办方', placeholder: '如 MAA / BPhO' },
    { key: 'deadline', label: '报名/截止日期', type: 'date' },
    { key: 'eligibility', label: '适合年级', type: 'select', options: ['G9', 'G10', 'G11', 'G12', 'G10-G12', '不限'] },
    { key: 'location', label: '比赛形式/地点', placeholder: '如 线上初赛 / 线下中国站' },
    { key: 'level', label: '难度', type: 'select', options: ['入门', '中级', '中级-高级', '高级'] },
  ],
  club: [
    { key: 'founder', label: '创始人 / 负责人', placeholder: '如 郑玥琦' },
    { key: 'activity_date', label: '活动时间', placeholder: '如 2024-2026' },
    { key: 'club_status', label: '当前状态', type: 'select', options: ['持续招新', '长期项目', '项目归档', '暂停活动'] },
    { key: 'contact', label: '联系方式', placeholder: '如 高三郑玥琦 / 公众号' },
  ],
  legacy: [
    { key: 'target', label: '面向对象', placeholder: '如 G11 选课 / 美本申请 / AP Seminar' },
    { key: 'year', label: '年份', placeholder: '如 2026' },
    { key: 'author_stage', label: '写下时的阶段', placeholder: '如 G12 / 已毕业' },
  ],
};

const LINK_LABELS: Record<HubModule, string> = {
  course: '资料链接（可选）',
  competition: '官网 / 报名链接',
  club: '活动资料链接（可选）',
  legacy: '相关链接（可选）',
};

const BODY_LABELS: Record<HubModule, string> = {
  course: '资料说明 / 正文',
  competition: '竞赛介绍与备赛建议',
  club: '社团档案正文',
  legacy: '经验正文',
};

function normaliseLinkUrl(value: string) {
  const raw = value.trim();
  if (!raw) return '';
  if (raw.startsWith('/') && !raw.startsWith('//') && !raw.includes('\\')) return raw;
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) {
    if (!/^https?:\/\//i.test(raw)) throw new Error('仅支持 http 或 https 链接。');
    return raw;
  }
  if (raw.startsWith('//') || raw.includes('\\')) throw new Error('链接格式不正确。');
  return `https://${raw}`;
}

interface HubCreateModalProps {
  open: boolean;
  module: HubModule;
  config: HubModuleConfig;
  initialItem?: HubItem | null;
  onClose: () => void;
  onSaved: (item: HubItem) => void;
}

export function HubCreateModal({
  open,
  module,
  config,
  initialItem,
  onClose,
  onSaved,
}: HubCreateModalProps) {
  const { toast } = useToast();
  const isEditing = Boolean(initialItem);
  const fields = MODULE_FIELDS[module];
  const draft = useMemo(() => hubCollection.draft(module), [module]);
  const activeForm = useRef<object | null>(null);
  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [body, setBody] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [metadata, setMetadata] = useState<Record<string, string>>({});
  const [files, setFiles] = useState<File[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [uploadPercent, setUploadPercent] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const [draftRestored, setDraftRestored] = useState(false);

  useLayoutEffect(() => {
    if (!open) return;
    activeForm.current = {};
    return () => { activeForm.current = null; };
  }, [open, initialItem]);

  useEffect(() => {
    if (!open) return;
    setSubmitting(false);
    setUploadPercent(null);
    setFiles([]);
    setDragging(false);

    if (initialItem) {
      setTitle(initialItem.title || '');
      setSummary(initialItem.summary || '');
      setBody(initialItem.body || '');
      setTagsText((initialItem.tags || []).join(', '));
      setLinkUrl(initialItem.link_url || '');
      setMetadata(initialItem.metadata || {});
      setDraftRestored(false);
      return;
    }

    const saved = draft.read();
    setTitle(saved?.title ?? '');
    setSummary(saved?.summary ?? '');
    setBody(saved?.body ?? '');
    setTagsText(saved?.tagsText ?? '');
    setLinkUrl(saved?.linkUrl ?? '');
    setMetadata(saved?.metadata ?? {});
    setDraftRestored(Boolean(saved));
  }, [open, initialItem, draft]);

  useEffect(() => {
    if (!open || isEditing || submitting) return;
    const timer = window.setTimeout(() => {
      const hasDraft = title.trim() || summary.trim() || body.trim();
      draft.write(hasDraft ? { title, summary, body, tagsText, linkUrl, metadata } : null);
    }, 320);
    return () => window.clearTimeout(timer);
  }, [open, isEditing, submitting, draft, title, summary, body, tagsText, linkUrl, metadata]);

  const tags = useMemo(
    () => tagsText.split(/[,，]/).map((tag) => tag.trim()).filter(Boolean).slice(0, 8),
    [tagsText],
  );

  const setMeta = (key: string, value: string) => {
    setMetadata((current) => ({ ...current, [key]: value }));
  };

  const handleFiles = (selected: FileList | null) => {
    if (!selected) return;
    const incoming = Array.from(selected);
    const tooLarge = incoming.filter((file) => file.size > 20 * 1024 * 1024);
    const accepted = incoming.filter((file) => file.size <= 20 * 1024 * 1024);
    if (tooLarge.length) {
      toast({ title: `${tooLarge.length} 个文件超过 20MB`, description: '请压缩后重新上传，或改用外部链接。', variant: 'error' });
    }
    setFiles((current) => {
      const merged = [...current, ...accepted];
      if (merged.length > 8) {
        toast({ title: '一次最多 8 个附件', description: '请先上传 8 个，其余可在保存后补充。' });
      }
      return merged.slice(0, 8);
    });
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submitting) return;
    if (!title.trim()) {
      toast({ title: '请填写标题', description: '标题用于在列表中标识该内容。', variant: 'error' });
      return;
    }
    let linkUrlValue = '';
    try {
      linkUrlValue = normaliseLinkUrl(linkUrl);
    } catch (error) {
      toast({
        title: '链接格式不正确',
        description: error instanceof Error ? error.message : '链接格式不正确。',
        variant: 'error',
      });
      return;
    }
    const active = activeForm.current;
    setSubmitting(true);
    const payload: HubItemPayload = {
      module,
      title: title.trim(),
      summary: summary.trim(),
      body: body.trim(),
      category: initialItem?.category || '',
      tags,
      link_url: linkUrlValue,
      metadata,
    };
    try {
      const saved = await hubCollection.saveItem(payload, initialItem?.id, files, (percent) => {
        if (activeForm.current === active) setUploadPercent(percent);
      });
      if (!saved) return;
      if (!isEditing) draft.write(null);
      if (activeForm.current !== active) return;
      if (saved.attachmentFailure) {
        const { error } = saved.attachmentFailure;
        console.error('附件上传失败:', error);
        toast({
          title: '内容已保存，但附件上传失败',
          description: getErrorMessage(error, '正文已保存，附件可稍后在编辑中补充。'),
          variant: 'error',
        });
      }
      toast({
        title: isEditing ? '修改已保存' : '发布成功',
        description: isEditing ? '已更新。' : undefined,
        variant: 'success',
      });
      onSaved(saved.item);
    } catch (error) {
      if (activeForm.current !== active) return;
      console.error('保存失败:', error);
      toast({
        title: '保存失败',
        description: getErrorMessage(error, '保存失败，请重试。'),
        variant: 'error',
      });
    } finally {
      if (activeForm.current === active) {
        setSubmitting(false);
        setUploadPercent(null);
      }
    }
  };


  return (
    <Modal
      open={open}
      onClose={() => { if (!submitting) onClose(); }}
      className="max-w-2xl"
      showClose={!submitting}
      label={isEditing ? '编辑内容' : config.createLabel}
    >
      <form onSubmit={handleSubmit}>
        <div className="px-6 pb-5 pt-7 sm:px-8">
          <div className="pr-10">
            <h2 className="text-[22px] font-semibold tracking-[-0.02em] text-[color:var(--page-ink,#171512)] dark:text-[#edebe6]">
              {isEditing ? '编辑内容' : config.createLabel}
            </h2>
            {draftRestored && (
              <div className="mt-3 flex items-center justify-between gap-3 rounded-lg border border-[color:var(--panel-line,#ded8ce)] bg-[var(--panel-soft,#f2f0ec)] px-3 py-2 text-[11px] text-[color:var(--page-muted,#6f6657)] dark:border-[#37332b] dark:bg-[#221f1b] dark:text-[#c6bfb2]">
                <span>已恢复上次未发布的草稿。</span>
                <button
                  type="button"
                  onClick={() => {
                    draft.write(null);
                    setTitle(''); setSummary(''); setBody(''); setTagsText(''); setLinkUrl(''); setMetadata({});
                    setDraftRestored(false);
                  }}
                  className="shrink-0 text-[color:var(--page-muted,#6a6254)] underline decoration-[color:var(--panel-line-strong,#cac3b7)] underline-offset-4 dark:text-[#E08A6F]"
                >
                  清空草稿
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="max-h-[calc(100vh-17rem)] space-y-5 overflow-y-auto overscroll-contain px-6 py-6 sm:px-8">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="sm:col-span-2">
              <span className="mb-1.5 block text-xs font-semibold text-[color:var(--page-ink-secondary,#4a453b)] dark:text-[#cbc4b9]">标题 <span className="text-[#98402F]">*</span></span>
              <Input
                data-autofocus
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                maxLength={180}
                placeholder={
                  module === 'course' ? '如 AP 微积分 BC 期中复习笔记'
                    : module === 'competition' ? '如 AMC 12 备赛路线与真题索引'
                      : module === 'club' ? '如 电影社 2024-2026 活动档案'
                        : '如 G11 选课与 AP Seminar 经验'
                }
                className="h-11 rounded-md"
              />
              <span className="mt-1 block text-right text-[10px] tabular-nums text-[color:var(--page-faint,#a89d8a)]">{title.length} / 180</span>
            </label>
            <label className="sm:col-span-2">
              <span className="mb-1.5 block text-xs font-semibold text-[color:var(--page-ink-secondary,#4a453b)] dark:text-[#cbc4b9]">标签</span>
              <Input
                value={tagsText}
                onChange={(event) => setTagsText(event.target.value)}
                placeholder="多个标签用逗号分隔，例如：AP 微积分, 期中复习"
                className="h-11 rounded-md"
              />
            </label>
          </div>

          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-[color:var(--page-ink-secondary,#4a453b)] dark:text-[#cbc4b9]">摘要</span>
            <Input
              value={summary}
              onChange={(event) => setSummary(event.target.value)}
              maxLength={500}
              placeholder="用一句话概括内容"
              className="h-11 rounded-md"
            />
          </label>

          <div className="grid gap-4 sm:grid-cols-2">
            {fields.map((field) => (
              <label key={field.key} className={field.key === 'coverage' || field.key === 'contact' ? 'sm:col-span-2' : ''}>
                <span className="mb-1.5 block text-xs font-semibold text-[color:var(--page-ink-secondary,#4a453b)] dark:text-[#cbc4b9]">{field.label}</span>
                {field.type === 'select' ? (
                  <SimpleSelect
                    value={metadata[field.key] || ''}
                    onChange={(value) => setMeta(field.key, value)}
                    options={(field.options ?? []).map((option) => ({ value: option, label: option }))}
                    placeholder="请选择"
                    ariaLabel={field.label}
                  />
                ) : (
                  <Input
                    type={field.type === 'date' ? 'date' : 'text'}
                    value={metadata[field.key] || ''}
                    onChange={(event) => setMeta(field.key, event.target.value)}
                    placeholder={field.placeholder}
                    className="h-11 rounded-md"
                  />
                )}
              </label>
            ))}
          </div>

          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-[color:var(--page-ink-secondary,#4a453b)] dark:text-[#cbc4b9]">{BODY_LABELS[module]}</span>
            <Textarea
              value={body}
              onChange={(event) => setBody(event.target.value)}
              rows={8}
              maxLength={30000}
              placeholder="可分段填写背景、重点与使用建议。"
              className="min-h-[180px] rounded-md leading-7"
              onKeyDown={(event) => {
                if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                  event.preventDefault();
                  event.currentTarget.form?.requestSubmit();
                }
              }}
            />
            <span className="mt-1 flex items-center justify-between text-[10px] text-[color:var(--page-faint,#a89d8a)]">
              <span>Ctrl / ⌘ + Enter 提交</span>
              <span className="tabular-nums">{body.length} / 30000</span>
            </span>
          </label>

          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-[color:var(--page-ink-secondary,#4a453b)] dark:text-[#cbc4b9]">{LINK_LABELS[module]}</span>
            <Input
              value={linkUrl}
              onChange={(event) => setLinkUrl(event.target.value)}
              placeholder="https://..."
              className="h-11 rounded-md"
            />
            <span className="mt-1 block text-[10px] leading-5 text-[color:var(--page-faint,#a89d8a)]">支持完整网址；省略协议时将自动补全为 https://。</span>
          </label>

          <div>
            <span className="mb-1.5 block text-xs font-semibold text-[color:var(--page-ink-secondary,#4a453b)] dark:text-[#cbc4b9]">附件</span>
            <label
              onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={(event) => {
                event.preventDefault();
                setDragging(false);
                handleFiles(event.dataTransfer.files);
              }}
              className={`flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed px-4 py-5 text-[12.5px] transition-colors duration-150 ${
                dragging
                  ? 'border-[#B4552D] bg-[color:var(--panel-soft,#f1ede7)] text-[#8B3A2B] dark:border-[#E08A6F] dark:bg-[#282520] dark:text-[#E08A6F]'
                  : 'border-[color:var(--panel-line-strong,#d3cec4)] bg-[var(--panel-soft,#f4f2ee)] text-[color:var(--page-faint,#8e836f)] hover:border-[color:var(--panel-line-hover,#b5ab9b)] hover:bg-[color:var(--panel-selected,#eeeae3)] dark:border-[#39352d] dark:bg-[#23201b] dark:text-[#aea391] dark:hover:border-[#5b5448] dark:hover:bg-[#292620]'
              }`}
            >
              <FilePlus2 className="h-5 w-5" />
              <span>{dragging ? '松开以添加附件' : '选择文件或拖拽至此处'}（单个不超过 20MB）</span>
              <input
                type="file"
                multiple
                className="hidden"
                accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,.md,.png,.jpg,.jpeg,.gif,.webp,.zip"
                onChange={(event) => {
                  handleFiles(event.target.files);
                  event.target.value = '';
                }}
              />
            </label>
            {files.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-2">
                {files.map((file, index) => (
                  <span key={`${file.name}-${index}`} className="inline-flex items-center gap-1.5 rounded-sm bg-[color:var(--panel-selected,#eae6e0)] px-3 py-1.5 text-xs text-[color:var(--page-ink-secondary,#564f44)] dark:bg-[#25221d] dark:text-[#cbc4b9]">
                    <Paperclip className="h-3.5 w-3.5" />
                    {file.name}
                    <button type="button" onClick={() => setFiles((current) => current.filter((_, i) => i !== index))} className="rounded-sm p-0.5 transition-colors hover:bg-[color:var(--panel-selected,#ded8ce)] dark:hover:bg-[#39352d]">
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="sticky bottom-0 flex items-center justify-between gap-3 border-t border-[color:var(--panel-line,#ded8ce)] bg-[#FFFFFF]/90 px-6 py-4  sm:px-8 dark:border-[#2c2923] dark:bg-[#1d1b17]">
          <p className="hidden text-xs text-[color:var(--page-faint,#9e917b)] sm:block dark:text-[#928775]">
            {uploadPercent !== null
              ? `正在上传附件 ${uploadPercent}%`
              : '发布后仍可编辑。'}
          </p>
          <div className="ml-auto flex gap-2">
            <Button type="button" variant="ghost" onClick={onClose} disabled={submitting}>取消</Button>
            <Button type="submit" disabled={submitting || !title.trim()} className="gap-2 rounded-md">
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              {submitting ? (uploadPercent !== null ? `上传中 ${uploadPercent}%` : '保存中...') : isEditing ? '保存修改' : '发布'}
            </Button>
          </div>
        </div>
      </form>
    </Modal>
  );
}

