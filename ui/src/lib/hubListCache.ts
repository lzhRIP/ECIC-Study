import { getHubItems, type HubItem, type HubModule } from '@/services/hubApi';

export interface HubListSnapshot {
  key: string;
  items: HubItem[];
  total: number;
  hasMore: boolean;
  page: number;
  at: number;
}

export interface HubListKeyParams {
  module: string;
  q?: string;
  sort?: string;
  mine?: boolean;
  favorites?: boolean;
}

const MAX_ENTRIES = 24;
const FRESH_MS = 60_000;

const cache = new Map<string, HubListSnapshot>();

export function hubListKey(params: HubListKeyParams): string {
  return [
    params.module,
    (params.q || '').trim().toLowerCase(),
    params.sort || 'latest',
    params.mine ? 'mine' : '',
    params.favorites ? 'fav' : '',
  ].join('|');
}

export function readHubList(key: string): HubListSnapshot | null {
  return cache.get(key) || null;
}

export function writeHubList(snapshot: HubListSnapshot) {
  cache.set(snapshot.key, snapshot);
  if (cache.size <= MAX_ENTRIES) return;
  const oldest = [...cache.entries()].sort((a, b) => a[1].at - b[1].at)[0];
  if (oldest) cache.delete(oldest[0]);
}

export function isHubListFresh(snapshot: HubListSnapshot | null): boolean {
  return Boolean(snapshot && Date.now() - snapshot.at < FRESH_MS);
}

let prefetched = false;

/** 登录、退出、切换身份后，缓存里的 liked / favorited 会过期，直接清掉。 */
export function clearHubListCache() {
  cache.clear();
  // 身份变了要允许重新预取，否则访客升级成账号后再回首页不会预热
  prefetched = false;
}

/** 在详情里点过赞/收藏后，把列表缓存里的同一条也同步一下。 */
export function patchCachedHubItem(id: number, patch: Partial<HubItem>) {
  cache.forEach((snapshot, key) => {
    if (!snapshot.items.some((item) => item.id === id)) return;
    cache.set(key, {
      ...snapshot,
      items: snapshot.items.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    });
  });
}

const PREFETCH_MODULES: HubModule[] = ['course', 'competition', 'club', 'legacy'];

/**
 * 首页空闲时先把四个板块的第一页拿回来。
 * 这样第一次点「资料库」也不用等请求，直接有内容。
 */
export async function prefetchHubLists() {
  if (prefetched) return;
  prefetched = true;
  await Promise.all(
    PREFETCH_MODULES.map(async (module) => {
      const key = hubListKey({ module, sort: 'latest' });
      if (isHubListFresh(cache.get(key) || null)) return;
      try {
        const response = await getHubItems({ module, sort: 'latest', page: 1, per_page: 12 });
        writeHubList({
          key,
          items: response.items,
          total: response.total,
          hasMore: response.has_more,
          page: response.page,
          at: Date.now(),
        });
      } catch {
        // 预取失败不影响正常打开，下次进页面会自己请求
      }
    }),
  );
}
