import type {
  HubComment, HubItem, HubItemPayload, HubListParams, HubModule, HubReaction,
} from '../services/hubApi.ts';
import type { SessionIdentity } from './identitySession.ts';

type HubApi = Pick<typeof import('../services/hubApi.ts'),
  | 'getHubItems' | 'getHubItem' | 'createHubItem' | 'updateHubItem' | 'deleteHubItem' | 'uploadHubFiles'
  | 'toggleHubReaction' | 'addHubComment' | 'deleteHubComment' | 'uploadCommentFiles'
  | 'deleteHubAttachment' | 'deleteCommentAttachment'
>;

export type HubView = 'all' | 'mine' | 'favorites';
export type HubSort = NonNullable<HubListParams['sort']>;

export interface HubQuery {
  module: HubModule;
  q?: string;
  sort?: HubSort;
  view?: HubView;
}

interface HubDraft {
  title: string;
  summary: string;
  body: string;
  tagsText: string;
  linkUrl: string;
  metadata: Record<string, string>;
}

interface ListEntry {
  params: HubListParams;
  ids: number[];
  page: number;
  total: number;
  hasMore: boolean;
  loadedAt?: number;
  invalidation: number;
  loadingMore: boolean;
  error: '' | 'initial' | 'more';
}

type ItemPatch = (item: HubItem) => Partial<HubItem>;

interface Entity {
  base: HubItem;
  visible: HubItem;
  readAt: number;
  mutatedAt: number;
  pending: Map<string, ItemPatch>;
}

const FRESH_MS = 60_000;
const MAX_LISTS = 24;
const MODULES: HubModule[] = ['course', 'competition', 'club', 'legacy'];

function resolveQuery(query: HubQuery) {
  const q = query.q?.trim() || undefined;
  const params: HubListParams = {
    module: q ? undefined : query.module,
    q,
    sort: query.sort ?? 'latest',
    mine: query.view === 'mine' || undefined,
    favorites: query.view === 'favorites' || undefined,
    per_page: 12,
  };
  return { params, key: `list:${JSON.stringify(params)}` };
}

interface CollectionOptions {
  now?: () => number;
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
}

export function createHubCollection(api: HubApi, { now = Date.now, storage }: CollectionOptions = {}) {
  const lists = new Map<string, ListEntry>();
  const details = new Map<number, 'loading' | 'ready' | 'error' | 'missing'>();
  const entities = new Map<number, Entity>();
  const requests = new Map<string, number>();
  const listeners = new Set<() => void>();
  let sequence = 0;
  let revision = 0;
  let identity: SessionIdentity | null = null;
  let sessionVersion = 0;

  function publish() {
    revision++;
    listeners.forEach((listener) => listener());
  }

  function setIdentity(next: SessionIdentity | null) {
    if (next?.id === identity?.id && next?.role === identity?.role) return;
    identity = next;
    sessionVersion++;
    lists.clear();
    details.clear();
    entities.clear();
    requests.clear();
    publish();
  }

  // List loads, pagination, prefetch and detail loads all use the same commit guard.
  async function request<T>(key: string, load: () => Promise<T>, accept: (value: T, order: number) => void, fail: () => void) {
    const order = ++sequence;
    requests.set(key, order);
    publish();
    try {
      const value = await load();
      if (requests.get(key) === order) accept(value, order);
    } catch {
      if (requests.get(key) === order) fail();
    } finally {
      if (requests.get(key) === order) {
        requests.delete(key);
        trimLists(key);
        pruneItems();
        publish();
      }
    }
  }

  function updateVisible(entity: Entity) {
    let item = entity.base;
    for (const patch of entity.pending.values()) item = { ...item, ...patch(item) };
    entity.visible = item;
  }

  function acceptItem(item: HubItem, order: number, detail = false) {
    const entity = entities.get(item.id);
    if (!entity) {
      entities.set(item.id, { base: item, visible: item, readAt: order, mutatedAt: 0, pending: new Map() });
      return;
    }

    // A read during a write can already include that write on the server. Keep the
    // confirmed base stable until the optimistic operation has settled.
    if (entity.pending.size || order < entity.mutatedAt) return;
    if (order >= entity.readAt) {
      entity.base = { ...entity.base, ...item };
      entity.readAt = order;
    } else if (detail) {
      const { body, attachments, comments } = item;
      entity.base = { ...entity.base, body, attachments, comments };
    }
    updateVisible(entity);
  }

  function pruneItems() {
    if (requests.size) return;
    const retained = new Set(details.keys());
    for (const list of lists.values()) {
      for (const id of list.ids) retained.add(id);
    }
    for (const [id, entity] of entities) {
      if (!retained.has(id) && !entity.pending.size) entities.delete(id);
    }
  }

  function trimLists(activeKey: string) {
    for (const key of lists.keys()) {
      if (lists.size <= MAX_LISTS) break;
      if (key !== activeKey && !requests.has(key)) lists.delete(key);
    }
  }

  function getList(query: HubQuery) {
    const { key } = resolveQuery(query);
    const entry = lists.get(key);
    const pending = requests.has(key);
    return {
      items: entry?.ids.flatMap((id) => {
        const item = entities.get(id)?.visible;
        return item ? [item] : [];
      }) ?? [],
      total: entry?.total ?? 0,
      hasMore: entry?.hasMore ?? false,
      loading: !entry?.page && !entry?.error,
      refreshing: Boolean(entry?.page && pending && !entry.loadingMore),
      loadingMore: Boolean(pending && entry?.loadingMore),
      error: entry?.error ?? '',
      invalidation: entry?.invalidation ?? 0,
    };
  }

  async function loadList(query: HubQuery, mode: 'normal' | 'refresh' | 'more' = 'normal') {
    const { key, params } = resolveQuery(query);
    let entry = lists.get(key);
    if (mode !== 'refresh' && requests.has(key)) return;
    if (mode === 'more' && !entry?.hasMore) return;
    if (!entry) {
      entry = { params, ids: [], page: 0, total: 0, hasMore: false, invalidation: 0, loadingMore: false, error: '' };
    }
    lists.delete(key);
    lists.set(key, entry);
    if (mode === 'normal' && entry.loadedAt !== undefined && now() - entry.loadedAt < FRESH_MS) return;

    const target = entry;
    const more = mode === 'more' && target.loadedAt !== undefined;
    const page = more ? target.page + 1 : 1;
    target.loadingMore = more;
    target.error = '';
    return request(key, () => api.getHubItems({ ...params, page }), (response, order) => {
      for (const item of response.items) acceptItem(item, order);
      const ids = response.items.map((item) => item.id);
      target.ids = more ? [...new Set([...target.ids, ...ids])] : ids;
      target.page = response.page;
      target.total = response.total;
      target.hasMore = response.has_more;
      if (!more) target.loadedAt = now();
    }, () => {
      if (more) target.error = 'more';
      else if (!target.page || mode === 'refresh') target.error = 'initial';
    });
  }

  function cancelList(query: HubQuery) {
    const { key } = resolveQuery(query);
    if (requests.delete(key)) {
      trimLists(key);
      pruneItems();
      publish();
    }
  }

  function prefetch() {
    return Promise.all(MODULES.map((module) => loadList({ module })));
  }

  function invalidateLists(module: HubModule, options: { remove?: number; favoritesOnly?: boolean } = {}) {
    for (const [key, entry] of lists) {
      if (options.favoritesOnly && !entry.params.favorites) continue;
      const containsRemovedItem = options.remove !== undefined && entry.ids.includes(options.remove);
      if (entry.params.module && entry.params.module !== module && !containsRemovedItem) continue;
      requests.delete(key);
      entry.loadedAt = undefined;
      entry.invalidation++;
      if (containsRemovedItem) {
        entry.ids = entry.ids.filter((id) => id !== options.remove);
        entry.total = Math.max(0, entry.total - 1);
      }
    }
    pruneItems();
  }

  function loadDetail(id: number) {
    details.set(id, 'loading');
    return request(`detail:${id}`, () => api.getHubItem(id), (item, order) => {
      acceptItem(item, order, true);
      details.set(id, 'ready');
    }, () => details.set(id, 'error'));
  }

  function cancelDetail(id: number) {
    requests.delete(`detail:${id}`);
    if (!details.delete(id)) return;
    pruneItems();
    publish();
  }

  function getDetail(id: number) {
    const status = details.get(id);
    const entity = entities.get(id);
    return {
      item: status === 'ready' ? entity?.visible : undefined,
      loading: status === undefined || status === 'loading',
      error: status === 'error',
      reacting: entity?.pending.has('reaction') ?? false,
    };
  }

  async function mutateItem(
    id: number, key: string, optimistic: ItemPatch,
    send: () => Promise<ItemPatch>, afterCommit?: (item: HubItem) => void,
  ) {
    const entity = entities.get(id);
    if (!entity || entity.pending.has(key)) return false;
    entity.pending.set(key, optimistic);
    updateVisible(entity);
    publish();
    try {
      const commit = await send();
      if (entities.get(id) !== entity) return false;
      entity.base = { ...entity.base, ...commit(entity.base) };
      entity.mutatedAt = ++sequence;
      afterCommit?.(entity.base);
      return true;
    } catch (error) {
      if (entities.get(id) !== entity) return false;
      throw error;
    } finally {
      if (entities.get(id) === entity) {
        entity.pending.delete(key);
        updateVisible(entity);
        pruneItems();
        publish();
      }
    }
  }

  function toggleReaction(id: number, reaction: HubReaction) {
    const favorite = reaction === 'favorite';
    return mutateItem(id, 'reaction', (item) => favorite
      ? { favorited: !item.favorited, favorites: Math.max(0, item.favorites + (item.favorited ? -1 : 1)) }
      : { liked: !item.liked, likes: Math.max(0, item.likes + (item.liked ? -1 : 1)) }, async () => {
      const confirmed = await api.toggleHubReaction(id, reaction);
      return () => confirmed;
    }, (item) => {
      if (favorite) invalidateLists(item.module, { favoritesOnly: true, remove: item.favorited ? undefined : id });
    });
  }

  async function addComment(id: number, comment: HubComment, files: File[]) {
    const entity = entities.get(id);
    const append = (entry: HubComment): ItemPatch => (item) => ({
      comments: [...(item.comments ?? []), entry], comments_count: item.comments_count + 1,
    });
    let attachmentFailure: { attachmentError: unknown } | undefined;
    const committed = await mutateItem(id, 'comment:new', append(comment), async () => {
      let saved = await api.addHubComment(id, comment.body);
      if (files.length && entities.get(id) === entity) {
        try {
          const attachments = await api.uploadCommentFiles(saved.id, files);
          saved = { ...saved, attachments };
        } catch (error) {
          attachmentFailure = { attachmentError: error };
        }
      }
      return append(saved);
    });
    return committed ? attachmentFailure : undefined;
  }

  function deleteComment(id: number, commentId: number) {
    const remove: ItemPatch = (item) => item.comments?.some((entry) => entry.id === commentId) ? {
      comments: item.comments.filter((entry) => entry.id !== commentId),
      comments_count: Math.max(0, item.comments_count - 1),
    } : {};
    return mutateItem(id, `comment-delete:${commentId}`, remove, async () => {
      await api.deleteHubComment(commentId);
      return remove;
    });
  }

  function deleteAttachment(id: number, attachmentId: number) {
    const remove: ItemPatch = (item) => item.attachments?.some((entry) => entry.id === attachmentId) ? {
      attachments: item.attachments.filter((entry) => entry.id !== attachmentId),
      attachments_count: Math.max(0, item.attachments_count - 1),
    } : {};
    return mutateItem(id, `attachment-delete:${attachmentId}`, remove, async () => {
      await api.deleteHubAttachment(attachmentId);
      return remove;
    });
  }

  function deleteCommentAttachment(id: number, commentId: number, attachmentId: number) {
    const remove: ItemPatch = (item) => ({
      comments: item.comments?.map((comment) => comment.id === commentId ? {
        ...comment, attachments: comment.attachments?.filter((attachment) => attachment.id !== attachmentId),
      } : comment),
    });
    return mutateItem(id, `comment-attachment-delete:${attachmentId}`, remove, async () => {
      await api.deleteCommentAttachment(attachmentId);
      return remove;
    });
  }

  async function deleteItem(item: Pick<HubItem, 'id' | 'module'>) {
    const session = sessionVersion;
    await api.deleteHubItem(item.id);
    // The server changed even if the user has switched accounts in the meantime.
    requests.delete(`detail:${item.id}`);
    if (details.has(item.id)) details.set(item.id, 'missing');
    entities.delete(item.id);
    invalidateLists(item.module, { remove: item.id });
    publish();
    return session === sessionVersion;
  }

  async function saveItem(payload: HubItemPayload, id: number | undefined, files: File[], onProgress: (percent: number) => void) {
    const session = sessionVersion;
    const item = id === undefined ? await api.createHubItem(payload) : await api.updateHubItem(id, payload);
    if (session === sessionVersion) {
      const entity = entities.get(item.id);
      if (entity) {
        const { title, summary, body, category, tags, link_url, metadata, updated_at } = item;
        entity.base = { ...entity.base, title, summary, body, category, tags, link_url, metadata, updated_at };
        entity.mutatedAt = ++sequence;
        updateVisible(entity);
      }
    }
    invalidateLists(item.module);
    publish();
    if (session !== sessionVersion) return null;

    let attachmentFailure: { error: unknown } | undefined;
    if (files.length) {
      try {
        await api.uploadHubFiles(item.id, files, (percent) => {
          if (session === sessionVersion) onProgress(percent);
        });
        invalidateLists(item.module);
        publish();
      } catch (error) {
        attachmentFailure = { error };
      }
    }
    return session === sessionVersion ? { item, attachmentFailure } : null;
  }

  function draft(module: HubModule) {
    const session = sessionVersion;
    const key = identity && `ecic_hub_draft_${identity.id}_${module}`;
    return {
      read(): HubDraft | null {
        if (!key || session !== sessionVersion) return null;
        try {
          const raw = storage?.getItem(key);
          return raw ? JSON.parse(raw) : null;
        } catch {
          return null;
        }
      },
      write(value: HubDraft | null) {
        if (!key || session !== sessionVersion) return;
        try {
          if (value) storage?.setItem(key, JSON.stringify(value));
          else storage?.removeItem(key);
        } catch {
          // Storage can be unavailable while the form is still usable.
        }
      },
    };
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    getRevision: () => revision,
    getSessionVersion: () => sessionVersion,
    setIdentity,
    getList, loadList, cancelList, prefetch,
    getDetail, loadDetail, cancelDetail,
    toggleReaction, addComment, deleteComment, deleteAttachment, deleteCommentAttachment,
    deleteItem, saveItem, draft,
  };
}
