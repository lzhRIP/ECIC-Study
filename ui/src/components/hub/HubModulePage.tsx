import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ChevronDown, Loader2, Plus, RefreshCw, Search, X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { SimpleSelect } from '@/components/ui/simple-select';
import { AnimatedTabs } from '@/components/ui/animated-tabs';
import { HubCreateModal } from '@/components/hub/HubCreateModal';
import { HubDetailModal } from '@/components/hub/HubDetailModal';
import { HubItemCard } from '@/components/hub/HubItemCard';
import type { HubItem, HubModule } from '@/services/hubApi';
import { getHubItems } from '@/services/hubApi';
import { getHubConfig } from '@/lib/hubConfig';
import {
  hubListKey,
  patchCachedHubItem,
  readHubList,
  writeHubList,
} from '@/lib/hubListCache';
import { useAuth } from '@/contexts/AuthContext';
import { useAccountGate } from '@/components/layout/AccountGate';
import { cn } from '@/lib/utils';

type FilterMode = 'all' | 'mine' | 'favorites';
type SortMode = 'latest' | 'hot' | 'oldest';

interface HubModulePageProps {
  module: HubModule;
}

const VIEW_ITEMS: { key: FilterMode; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'mine', label: '我的发布' },
  { key: 'favorites', label: '我的收藏' },
];

const SORT_LABELS: Record<SortMode, string> = {
  latest: '最近更新',
  hot: '最多浏览',
  oldest: '最早发布',
};

function readView(value: string | null): FilterMode {
  return value === 'mine' || value === 'favorites' ? value : 'all';
}

function readSort(value: string | null): SortMode {
  return value === 'hot' || value === 'oldest' ? value : 'latest';
}

export function HubModulePage({ module }: HubModulePageProps) {
  const config = getHubConfig(module);
  const navigate = useNavigate();
  const { status, isGuest } = useAuth();
  const { ensureAccount, openGate } = useAccountGate();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialItem = Number(searchParams.get('item') || 0);

  const [items, setItems] = useState<HubItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [query, setQuery] = useState(searchParams.get('q') || '');
  const [debouncedQuery, setDebouncedQuery] = useState(searchParams.get('q') || '');
  const [sort, setSort] = useState<SortMode>(readSort(searchParams.get('sort')));
  const [filterMode, setFilterMode] = useState<FilterMode>(readView(searchParams.get('view')));
  const [detailId, setDetailId] = useState<number | null>(initialItem > 0 ? initialItem : null);
  const [createOpen, setCreateOpen] = useState(searchParams.get('create') === '1');
  const [editingItem, setEditingItem] = useState<HubItem | null>(null);
  const [refreshToken, setRefreshToken] = useState(0);

  const loadedOnceRef = useRef(false);
  const requestSeqRef = useRef(0);
  const skipCacheRef = useRef(false);
  const lastWrittenRef = useRef(searchParams.toString());
  const searchRef = useRef<HTMLInputElement | null>(null);

  const writeParams = (updates: Record<string, string | null>, replace = true) => {
    const next = new URLSearchParams(searchParams);
    Object.entries(updates).forEach(([key, value]) => {
      if (value === null || value === '') next.delete(key);
      else next.set(key, value);
    });
    lastWrittenRef.current = next.toString();
    setSearchParams(next, { replace });
  };

  // Back / forward and hand-written links update the controls, not just the list.
  useEffect(() => {
    const serialized = searchParams.toString();
    if (serialized === lastWrittenRef.current) return;
    lastWrittenRef.current = serialized;
    const nextQuery = searchParams.get('q') || '';
    setQuery(nextQuery);
    setDebouncedQuery(nextQuery);
    setSort(readSort(searchParams.get('sort')));
    setFilterMode(readView(searchParams.get('view')));
    const itemParam = Number(searchParams.get('item') || 0);
    setDetailId(itemParam > 0 ? itemParam : null);
    setCreateOpen(searchParams.get('create') === '1');
  }, [searchParams]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const value = query.trim();
      setDebouncedQuery(value);
      writeParams({ q: value || null });
    }, 260);
    return () => window.clearTimeout(timer);
    // writeParams intentionally follows the latest params snapshot.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      if (event.key === '/' && !typing) {
        event.preventDefault();
        searchRef.current?.focus();
      }
      if (event.key === 'Escape' && document.activeElement === searchRef.current && query) {
        event.preventDefault();
        setQuery('');
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [query]);

  useEffect(() => {
    if (status === 'loading') return;
    const seq = ++requestSeqRef.current;
    const firstLoad = !loadedOnceRef.current;
    const params = {
      // 搜索时跨全部板块，避免"在当前板块搜不到就等于没有"
      module: debouncedQuery ? undefined : module,
      q: debouncedQuery || undefined,
      sort,
      page: 1,
      per_page: 12,
      mine: filterMode === 'mine',
      favorites: filterMode === 'favorites',
    };
    const cacheKey = hubListKey({
      module: debouncedQuery ? '__all__' : module,
      q: debouncedQuery,
      sort,
      mine: filterMode === 'mine',
      favorites: filterMode === 'favorites',
    });
    const cached = skipCacheRef.current ? null : readHubList(cacheKey);
    skipCacheRef.current = false;

    // 有缓存就先渲染，用户点进来立刻看到内容，网络请求在后台对齐
    if (cached) {
      setItems(cached.items);
      setTotal(cached.total);
      setHasMore(cached.hasMore);
      setPage(cached.page);
      setLoading(false);
      setRefreshing(false);
    } else if (firstLoad) {
      setLoading(true);
    } else {
      setRefreshing(true);
    }
    setError('');

    getHubItems(params)
      .then((response) => {
        if (seq !== requestSeqRef.current) return;
        setItems(response.items);
        setTotal(response.total);
        setHasMore(response.has_more);
        setPage(response.page);
        loadedOnceRef.current = true;
        writeHubList({
          key: cacheKey,
          items: response.items,
          total: response.total,
          hasMore: response.has_more,
          page: response.page,
          at: Date.now(),
        });
      })
      .catch(() => {
        if (seq !== requestSeqRef.current) return;
        if (!cached) setError('内容加载失败，请重试。');
      })
      .finally(() => {
        if (seq !== requestSeqRef.current) return;
        setLoading(false);
        setRefreshing(false);
      });
  }, [module, debouncedQuery, sort, filterMode, refreshToken, status]);

  const loadMore = async () => {
    if (loadingMore) return;
    const seq = requestSeqRef.current;
    setLoadingMore(true);
    try {
      const response = await getHubItems({
        module: debouncedQuery ? undefined : module,
        q: debouncedQuery || undefined,
        sort,
        page: page + 1,
        per_page: 12,
        mine: filterMode === 'mine',
        favorites: filterMode === 'favorites',
      });
      if (seq !== requestSeqRef.current) return;
      setItems((current) => [...current, ...response.items]);
      setTotal(response.total);
      setHasMore(response.has_more);
      setPage(response.page);
    } catch {
      setError('加载失败，请重试。');
    } finally {
      setLoadingMore(false);
    }
  };

  const refresh = () => {
    // 发布、编辑、删除之后要拿真实数据，不能再用缓存里的旧列表
    skipCacheRef.current = true;
    setRefreshToken((value) => value + 1);
  };

  const patchItem = useCallback((id: number, patch: Partial<HubItem>) => {
    setItems((current) => current.map((item) => (item.id === id ? { ...item, ...patch } : item)));
    patchCachedHubItem(id, patch);
  }, []);

  const openDetail = (id: number) => {
    // 跨板块搜索时点到的可能是别的模块的条目，跳到它自己的页面打开，
    // 否则详情里的单位、分类、编辑权限都会张冠李戴。
    const target = items.find((entry) => entry.id === id);
    if (target && target.module !== module) {
      navigate(`${getHubConfig(target.module).path}?item=${id}`);
      return;
    }
    setDetailId(id);
    writeParams({ item: String(id), create: null }, false);
  };

  const closeDetail = () => {
    setDetailId(null);
    writeParams({ item: null }, true);
  };

  const openCreate = () => {
    if (status === 'loading') return;
    if (!ensureAccount()) return;
    setEditingItem(null);
    setCreateOpen(true);
    writeParams({ create: '1', item: null }, false);
  };

  useEffect(() => {
    if (!isGuest || filterMode === 'all') return;
    setFilterMode('all');
    writeParams({ view: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterMode, isGuest]);

  useEffect(() => {
    if (!isGuest || !createOpen) return;
    setCreateOpen(false);
    setEditingItem(null);
    writeParams({ create: null });
    openGate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [createOpen, openGate, isGuest]);

  const closeCreate = () => {
    setCreateOpen(false);
    setEditingItem(null);
    writeParams({ create: null }, true);
  };

  const clearFilters = () => {
    setQuery('');
    setDebouncedQuery('');
    setSort('latest');
    setFilterMode('all');
    writeParams({ q: null, cat: null, sort: null, view: null });
  };

  const searchActive = Boolean(query.trim() || sort !== 'latest');
  const filtersActive = searchActive || filterMode !== 'all';
  const searchAcrossModules = Boolean(debouncedQuery);

  const viewItems = useMemo(() => VIEW_ITEMS, []);

  return (
    <div className="space-y-5 pb-16">
      <PageHeader
        title={config.shortTitle}
        actions={
          <>
            <Button variant="outline" size="sm" className="gap-1.5 px-3" onClick={refresh} disabled={loading || refreshing}>
              <RefreshCw className={cn('h-3.5 w-3.5', (loading || refreshing) && 'animate-spin')} />
              刷新
            </Button>
            <Button onClick={openCreate} className="gap-1.5 px-4">
              <Plus className="h-3.5 w-3.5" />
              {config.createLabel}
            </Button>
          </>
        }
      />

      <section className="space-y-3" aria-label="筛选">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <AnimatedTabs
            items={viewItems}
            value={filterMode}
            onChange={(value) => {
              if (value !== 'all' && !ensureAccount()) return;
              setFilterMode(value);
              writeParams({ view: value === 'all' ? null : value });
            }}
            layoutId={`hub-view-${module}`}
            ariaLabel="内容范围"
            className="-ml-2.5"
          />

          <div className="flex items-center gap-2">
            <label className="relative min-w-0 flex-1 sm:w-[230px] sm:flex-none">
              <span className="sr-only">搜索资料</span>
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#a1947f]" />
              <Input
                ref={searchRef}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="搜索标题、科目或关键词"
                className="h-8 rounded-md border-[#e0dbd1] bg-white/70 pl-8 pr-8 text-[11.5px] dark:border-[#322e28] dark:bg-transparent"
              />
              {query && (
                <button
                  type="button"
                  aria-label="清空搜索"
                  onClick={() => setQuery('')}
                  className="absolute right-1.5 top-1/2 grid h-5 w-5 -translate-y-1/2 place-items-center rounded-full text-[#a89d8a] hover:bg-[#efebe5] hover:text-[#3b362e] dark:hover:bg-[#292620] dark:hover:text-[#e9e5de]"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
              {(loading || refreshing) && (
                <span className="absolute right-2 top-1/2 h-3 w-3 -translate-y-1/2 animate-spin rounded-full border border-[#d7d0c4] border-t-[#B4552D]" aria-hidden="true" />
              )}
            </label>

            <label className="relative">
              <span className="sr-only">排序方式</span>
              <SimpleSelect
                value={sort}
                onChange={(value) => {
                  const next = value as SortMode;
                  setSort(next);
                  writeParams({ sort: next === 'latest' ? null : next });
                }}
                options={(Object.entries(SORT_LABELS) as [SortMode, string][]).map(([value, label]) => ({ value, label }))}
                className="h-8 w-auto rounded-md border-[#e0dbd1] bg-white/70 pl-3 pr-2 text-[11.5px] text-[#60594c] hover:border-[#cdc7bc] focus-visible:border-[#B4552D] dark:border-[#322e28] dark:bg-transparent dark:text-[#c7c0b3]"
                ariaLabel="排序方式"
              />
            </label>
          </div>
        </div>

        <div className="flex min-h-[20px] flex-wrap items-center justify-between gap-2 text-[11px]">
          <p className="text-[#918673]" aria-live="polite">
            {loading ? '正在读取内容' : refreshing ? '正在更新筛选结果' : (
              <>
                找到 <span className="font-medium tabular-nums text-[#3b362e] dark:text-[#dfdad0]">{total}</span> 条内容
                {debouncedQuery && <>，关键词“{debouncedQuery}”{searchAcrossModules && <span className="text-[#a1947f]">（全部板块）</span>}</>}
              </>
            )}
          </p>
          {filtersActive && !loading && items.length > 0 && (
            <button
              type="button"
              onClick={clearFilters}
              className="rounded-md px-1.5 py-0.5 text-[#918673] transition-colors hover:bg-[#f2eee8] hover:text-[#6a6254] dark:hover:bg-[#221f1b] dark:hover:text-[#E08A6F]"
            >
              清除筛选
            </button>
          )}
        </div>
      </section>

      {refreshing && !loading && (
        <div className="-mt-3 h-[1.5px] w-full overflow-hidden rounded-full bg-[#ebe7e0] dark:bg-[#2d2a24]" aria-hidden="true">
          <div className="h-full w-1/3 animate-line-slide bg-[#B4552D]" />
        </div>
      )}

      {error && items.length === 0 ? (
        <div className="paper-card border-l-[3px] border-l-[#98402F] px-5 py-10">
          <p className="text-[13px] font-medium text-[#8B3A2B] dark:text-[#D99A87]">{error}</p>
          <Button variant="outline" className="mt-4" onClick={refresh}>重试</Button>
        </div>
      ) : loading ? (
        <div className="grid grid-cols-1 gap-x-8 md:grid-cols-2">
          {Array.from({ length: 6 }).map((_, index) => (
            <div key={index} className="border-t border-[#e7e3db] py-5 dark:border-[#2d2a24]">
              <div className="shimmer h-2.5 w-20 rounded" />
              <div className="shimmer mt-3 h-4 w-4/5 rounded" />
              <div className="shimmer mt-3 h-2.5 w-full rounded" />
              <div className="shimmer mt-2 h-2.5 w-2/3 rounded" />
            </div>
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="border-t border-[#e7e3db] px-6 py-16 text-center dark:border-[#2d2a24]">
          <h2 className="text-[17px] font-medium text-[#1d1b17] dark:text-[#f0ece6]">
            {filterMode === 'mine'
              ? '暂无发布内容'
              : filterMode === 'favorites'
                ? '暂无收藏内容'
                : debouncedQuery
                  ? '没有找到匹配的内容'
                  : searchActive
                    ? '暂无匹配内容'
                    : config.emptyTitle}
          </h2>
          <p className="mx-auto mt-2 max-w-md text-[12px] leading-6 text-[#918673]">
            {filterMode === 'mine'
              ? '发布的内容将显示在此处。'
              : filterMode === 'favorites'
                ? '在详情页收藏后，内容将显示在此处。'
                : debouncedQuery
                  ? '已搜索全部板块。可以换一个关键词，或到论坛里查看。'
                  : searchActive
                    ? '请调整排序或清除筛选条件。'
                    : config.emptyDescription}
          </p>
          <div className="mt-5 flex items-center justify-center gap-2">
            {filtersActive && <Button variant="outline" onClick={clearFilters} >清除筛选</Button>}
            {filterMode !== 'favorites' && (
              <Button onClick={openCreate} className="gap-1.5">
                <Plus className="h-3.5 w-3.5" /> {config.createLabel}
              </Button>
            )}
          </div>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-x-8 md:grid-cols-2">
            {items.map((item) => (
              <HubItemCard key={item.id} item={item} config={config} onOpen={openDetail} showModule={searchAcrossModules} />
            ))}
          </div>
          {hasMore && (
            <div className="flex justify-center pt-3">
              <Button variant="outline" className="gap-2" onClick={loadMore} disabled={loadingMore}>
                {loadingMore ? <Loader2 className="h-4 w-4 animate-spin" /> : <ChevronDown className="h-4 w-4" />}
                {loadingMore ? '加载中...' : '加载更多'}
              </Button>
            </div>
          )}
          {error && <p className="text-center text-[11.5px] text-[#98402F]">{error}</p>}
        </>
      )}

      <HubDetailModal
        open={detailId !== null}
        itemId={detailId}
        config={config}
        onClose={closeDetail}
        onChanged={refresh}
        onItemPatch={patchItem}
        onEdit={(item) => {
          closeDetail();
          setEditingItem(item);
          setCreateOpen(true);
          writeParams({ create: '1', item: null }, false);
        }}
      />

      <HubCreateModal
        open={createOpen}
        module={module}
        config={config}
        initialItem={editingItem}
        onClose={closeCreate}
        onSaved={(item) => {
          setCreateOpen(false);
          setEditingItem(null);
          setDetailId(item.id);
          writeParams({ create: null, item: String(item.id) }, true);
          refresh();
        }}
      />
    </div>
  );
}
