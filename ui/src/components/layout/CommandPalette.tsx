import { useEffect, useRef, useState } from 'react';
import { Command } from 'cmdk';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  BookMarked,
  CalendarDays,
  FileText,
  ListChecks,
  Loader2,
  MessageSquare,
  Plus,
  Search,
  Settings,
  SpellCheck2,
  UserRound,
} from 'lucide-react';

import { HUB_MODULES, getHubConfig } from '@/lib/hubConfig';
import { lockScroll, unlockScroll } from '@/lib/scroll-lock';
import { formatRelativeTime } from '@/lib/hubUtils';
import { searchAll, type SearchItem, type SearchResponse } from '@/services/searchApi';

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const DEBOUNCE_MS = 220;

export function CommandPalette({ open, onOpenChange }: CommandPaletteProps) {
  const navigate = useNavigate();
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const seqRef = useRef(0);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResponse | null>(null);
  const [searching, setSearching] = useState(false);
  const [failed, setFailed] = useState(false);
  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
  const keyword = query.trim();

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        onOpenChange(!open);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onOpenChange]);

  useEffect(() => {
    if (!open) return;
    returnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    lockScroll();
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      onOpenChange(false);
    };
    window.addEventListener('keydown', handleEscape);
    return () => {
      window.removeEventListener('keydown', handleEscape);
      unlockScroll();
      returnFocusRef.current?.focus();
    };
  }, [open, onOpenChange]);

  // 每次打开都是新的会话，不带上次的关键词和结果
  useEffect(() => {
    if (!open) return;
    setQuery('');
    setResults(null);
    setSearching(false);
    setFailed(false);
  }, [open]);

  useEffect(() => {
    if (!keyword) {
      seqRef.current += 1;
      setResults(null);
      setSearching(false);
      setFailed(false);
      return;
    }

    const seq = ++seqRef.current;
    setSearching(true);
    const timer = window.setTimeout(() => {
      searchAll(keyword)
        .then((data) => {
          if (seq !== seqRef.current) return;
          setResults(data);
          setFailed(false);
        })
        .catch(() => {
          if (seq !== seqRef.current) return;
          setResults(null);
          setFailed(true);
        })
        .finally(() => {
          if (seq === seqRef.current) setSearching(false);
        });
    }, DEBOUNCE_MS);

    return () => window.clearTimeout(timer);
  }, [keyword]);

  const go = (path: string) => {
    onOpenChange(false);
    navigate(path);
  };

  const openItem = (module: SearchItem['module'], id: number) => {
    go(`${getHubConfig(module).path}?item=${id}`);
  };

  const showResults = Boolean(keyword);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label="搜索与快捷操作"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-[90] flex items-start justify-center bg-[#171512]/28 px-4 pt-[13vh] backdrop-blur-[2px]"
          onClick={() => onOpenChange(false)}
        >
          <motion.div
            initial={{ opacity: 0, y: 8, scale: 0.99 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.995, transition: { duration: 0.12 } }}
            transition={{ type: 'spring', stiffness: 480, damping: 36, mass: 0.7 }}
            className="relative w-full max-w-[560px] overflow-hidden rounded-xl border border-[color:var(--panel-line,#e3ded5)] bg-white shadow-[0_28px_90px_-28px_rgba(32,26,18,0.45)] dark:border-[#322e28] dark:bg-[#1b1915]"
            onClick={(event) => event.stopPropagation()}
          >
            <Command shouldFilter={false} loop>
              <div className="flex items-center gap-3 border-b border-[color:var(--panel-line,#ebe7e1)] px-4 dark:border-[#2d2a24]">
                <Search className="h-4 w-4 shrink-0 text-[#918673]" />
                <Command.Input
                  autoFocus
                  value={query}
                  onValueChange={setQuery}
                  placeholder="搜索资料、论坛内容或操作"
                  className="h-12 w-full bg-transparent py-4 text-[13.5px] text-[#1d1b17] outline-none placeholder:text-[#a89d8a] dark:text-[#f0ece6] dark:placeholder:text-[#807664]"
                />
                {searching ? (
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#b9b0a0]" />
                ) : (
                  <kbd className="hidden shrink-0 rounded border border-[color:var(--panel-line,#e3ded5)] px-1.5 py-0.5 text-[10px] text-[#a1947f] sm:block dark:border-[#3a362e]">
                    esc
                  </kbd>
                )}
              </div>

              <Command.List className="hub-scrollbar max-h-[52vh] overflow-y-auto p-2">
                {!showResults && (
                  <>
                    <Command.Group heading="常用操作" className="[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-2 [&_[cmdk-group-heading]]:text-[10.5px] [&_[cmdk-group-heading]]:text-[#a1947f]">
                      <PaletteItem icon={<Plus className="h-4 w-4" />} label="上传一份资料" hint="课内笔记、讲义、练习题" onSelect={() => go('/library?create=1')} />
                      <PaletteItem icon={<MessageSquare className="h-4 w-4" />} label="打开自由论坛" hint="发帖、投票、匿名回复" onSelect={() => go('/forum')} />
                      <PaletteItem icon={<SpellCheck2 className="h-4 w-4" />} label="继续背单词" hint="词汇单元、错题与打卡" onSelect={() => go('/vocab')} />
                    </Command.Group>

                    <Command.Group heading="资料库" className="[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-2 [&_[cmdk-group-heading]]:text-[10.5px] [&_[cmdk-group-heading]]:text-[#a1947f]">
                      {HUB_MODULES.map((module) => {
                        const Icon = module.icon;
                        return (
                          <PaletteItem
                            key={module.module}
                            icon={<Icon className="h-4 w-4" />}
                            label={module.shortTitle}
                            hint={module.description}
                            onSelect={() => go(module.path)}
                          />
                        );
                      })}
                    </Command.Group>

                    <Command.Group heading="词汇" className="[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-2 [&_[cmdk-group-heading]]:text-[10.5px] [&_[cmdk-group-heading]]:text-[#a1947f]">
                      <PaletteItem icon={<BookMarked className="h-4 w-4" />} label="词书" hint="选择或管理词书" onSelect={() => go('/vocab/books')} />
                      <PaletteItem icon={<ListChecks className="h-4 w-4" />} label="错题本" hint="复习做错的词" onSelect={() => go('/vocab/review')} />
                      <PaletteItem icon={<CalendarDays className="h-4 w-4" />} label="打卡记录" hint="学习日历与每日明细" onSelect={() => go('/vocab/calendar')} />
                    </Command.Group>

                    <Command.Group heading="账户" className="[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-2 [&_[cmdk-group-heading]]:text-[10.5px] [&_[cmdk-group-heading]]:text-[#a1947f]">
                      <PaletteItem icon={<ArrowRight className="h-4 w-4" />} label="主页" hint="最近更新与全部资料" onSelect={() => go('/')} />
                      <PaletteItem icon={<UserRound className="h-4 w-4" />} label="个人资料" hint="昵称与个人简介" onSelect={() => go('/profile')} />
                      <PaletteItem icon={<Settings className="h-4 w-4" />} label="设置" hint="主题、动效与版本" onSelect={() => go('/settings')} />
                    </Command.Group>
                  </>
                )}

                {showResults && (
                  <>
                    {failed && (
                      <p className="px-3 py-8 text-center text-[12.5px] leading-6 text-[#8e836f] dark:text-[#a99e8b]">
                        搜索请求失败，请检查网络后重试。
                      </p>
                    )}

                    {!failed && !searching && results && results.total === 0 && (
                      <p className="px-3 py-8 text-center text-[12.5px] leading-6 text-[#8e836f] dark:text-[#a99e8b]">
                        没有找到与“{keyword}”相关的内容。
                      </p>
                    )}

                    {results && results.items.length > 0 && (
                      <Command.Group
                        heading={`资料库 · ${results.items.length}`}
                        className="[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-2 [&_[cmdk-group-heading]]:text-[10.5px] [&_[cmdk-group-heading]]:text-[#a1947f]"
                      >
                        {results.items.map((item) => {
                          const moduleTitle = getHubConfig(item.module).shortTitle;
                          const hitInTitle = item.title.toLowerCase().includes(keyword.toLowerCase());
                          return (
                            <ResultItem
                              key={`hub-${item.id}`}
                              value={`hub-${item.id}`}
                              icon={<FileText className="h-4 w-4" />}
                              title={<Highlight text={item.title} keyword={keyword} />}
                              meta={hitInTitle
                                ? `${moduleTitle}${item.category ? ` · ${item.category}` : ''} · ${formatRelativeTime(item.updated_at || '')}`
                                : `命中于${moduleTitle} · ${item.snippet || item.summary}`}
                              onSelect={() => openItem(item.module, item.id)}
                            />
                          );
                        })}
                      </Command.Group>
                    )}

                    {results && results.posts.length > 0 && (
                      <Command.Group
                        heading={`论坛 · ${results.posts.length}`}
                        className="[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-2 [&_[cmdk-group-heading]]:text-[10.5px] [&_[cmdk-group-heading]]:text-[#a1947f]"
                      >
                        {results.posts.map((post) => {
                          const kindLabel = post.kind === 'rating' ? '全民打分' : post.kind === 'poll' ? '投票' : '帖子';
                          const hitInTitle = post.title.toLowerCase().includes(keyword.toLowerCase());
                          return (
                            <ResultItem
                              key={`post-${post.id}`}
                              value={`post-${post.id}`}
                              icon={<MessageSquare className="h-4 w-4" />}
                              title={<Highlight text={post.title} keyword={keyword} />}
                              meta={hitInTitle
                                ? `${kindLabel}${post.category ? ` · ${post.category}` : ''} · ${formatRelativeTime(post.created_at || '')}`
                                : `命中于${kindLabel} · ${post.body}`}
                              onSelect={() => go(`/forum?post=${post.id}`)}
                            />
                          );
                        })}
                      </Command.Group>
                    )}

                    <Command.Group
                      heading="继续搜索"
                      className="[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-2 [&_[cmdk-group-heading]]:text-[10.5px] [&_[cmdk-group-heading]]:text-[#a1947f]"
                    >
                      <ResultItem
                        value="search-library"
                        icon={<Search className="h-4 w-4" />}
                        title={`在资料库中搜索“${keyword}”`}
                        meta="跨全部板块，查看完整结果"
                        onSelect={() => go(`/library?q=${encodeURIComponent(keyword)}`)}
                      />
                      <ResultItem
                        value="search-forum"
                        icon={<Search className="h-4 w-4" />}
                        title={`在论坛中搜索“${keyword}”`}
                        meta="按标题、正文与打分对象匹配"
                        onSelect={() => go(`/forum?q=${encodeURIComponent(keyword)}`)}
                      />
                    </Command.Group>
                  </>
                )}
              </Command.List>

              <div className="flex items-center justify-between border-t border-[color:var(--panel-line,#ebe7e1)] px-4 py-2.5 text-[10.5px] text-[#a1947f] dark:border-[#2d2a24]">
                <span>↑↓ 选择 · ↵ 打开</span>
                <span>{isMac ? '⌘K' : 'Ctrl K'} 随时打开</span>
              </div>
            </Command>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function Highlight({ text, keyword }: { text: string; keyword: string }) {
  const value = String(text || '');
  const needle = keyword.trim();
  if (!needle) return <>{value}</>;
  const index = value.toLowerCase().indexOf(needle.toLowerCase());
  if (index < 0) return <>{value}</>;
  return (
    <>
      {value.slice(0, index)}
      <mark className="rounded-sm bg-[#F6E2CE] px-0.5 text-[#8a3d1f] dark:bg-[#4a3623] dark:text-[#f0c9a8]">
        {value.slice(index, index + needle.length)}
      </mark>
      {value.slice(index + needle.length)}
    </>
  );
}

function PaletteItem({
  icon,
  label,
  hint,
  onSelect,
}: {
  icon: React.ReactNode;
  label: string;
  hint: string;
  onSelect: () => void;
}) {
  return (
    <Command.Item
      value={label}
      onSelect={onSelect}
      className="flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-left outline-none transition-colors duration-100 data-[selected=true]:bg-[var(--panel-soft,#f2f0eb)] dark:data-[selected=true]:bg-[#26231d]"
    >
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-md border border-[#eae6e0] text-[#716858] dark:border-[#35312a] dark:text-[#bdb4a5]">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[12.5px] text-[#2b2721] dark:text-[#e9e5de]">{label}</span>
        <span className="mt-0.5 block truncate text-[10.5px] text-[#a1947f]">{hint}</span>
      </span>
      <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[#b9b0a0]" />
    </Command.Item>
  );
}

function ResultItem({
  value,
  icon,
  title,
  meta,
  onSelect,
}: {
  value: string;
  icon: React.ReactNode;
  title: React.ReactNode;
  meta: string;
  onSelect: () => void;
}) {
  return (
    <Command.Item
      value={value}
      onSelect={onSelect}
      className="flex cursor-pointer items-start gap-3 rounded-lg px-3 py-2.5 text-left outline-none transition-colors duration-100 data-[selected=true]:bg-[var(--panel-soft,#f2f0eb)] dark:data-[selected=true]:bg-[#26231d]"
    >
      <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-md border border-[#eae6e0] text-[#716858] dark:border-[#35312a] dark:text-[#bdb4a5]">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[12.5px] text-[#2b2721] dark:text-[#e9e5de]">{title}</span>
        <span className="mt-0.5 block truncate text-[10.5px] text-[#a1947f]">{meta}</span>
      </span>
      <ArrowRight className="mt-1 h-3.5 w-3.5 shrink-0 text-[#b9b0a0]" />
    </Command.Item>
  );
}
