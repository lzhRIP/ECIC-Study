import assert from 'node:assert/strict';
import test from 'node:test';

import { createHubCollection, type HubQuery } from '../src/lib/hubCollection.ts';
import { publishSessionIdentity, subscribeSessionIdentity } from '../src/lib/identitySession.ts';
import type { HubComment, HubItem, HubListParams, HubListResponse } from '../src/services/hubApi.ts';

const course: HubQuery = { module: 'course' };
const mine: HubQuery = { ...course, view: 'mine' };
const hot: HubQuery = { ...course, sort: 'hot' };
const favorites: HubQuery = { ...course, view: 'favorites' };
const search: HubQuery = { module: 'club', q: 'notes' };
const club: HubQuery = { module: 'club' };

const author = {
  id: 1, username: 'reader', name: 'Reader', nickname: 'Reader', role: 'student', class_name: '', avatar_url: '',
};

function item(fields: Partial<HubItem> = {}): HubItem {
  return {
    id: 10, uid: 'item-10', module: 'course', title: 'Notes', summary: '', category: '', tags: [], link_url: '',
    metadata: {}, author, views: 1, likes: 2, favorites: 3, comments_count: 0, attachments_count: 0,
    liked: false, favorited: true, is_owner: true, can_manage: true, is_pinned: false,
    created_at: '', updated_at: '', ...fields,
  };
}

function page(items: HubItem[], paging: Partial<HubListResponse> = {}): HubListResponse {
  return { items, page: 1, total: items.length, pages: 1, has_more: false, per_page: 12, ...paging };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

type Api = Parameters<typeof createHubCollection>[0];

function api(overrides: Partial<Api> = {}): Api {
  const unexpected = async () => assert.fail('Unexpected API call');
  return {
    getHubItems: unexpected, getHubItem: unexpected, createHubItem: unexpected, updateHubItem: unexpected,
    deleteHubItem: unexpected, uploadHubFiles: unexpected, toggleHubReaction: unexpected, addHubComment: unexpected,
    deleteHubComment: unexpected, uploadCommentFiles: unexpected, deleteHubAttachment: unexpected,
    deleteCommentAttachment: unexpected, ...overrides,
  };
}

test('normalizes request parameters and gives prefetch and cross-module search the same freshness policy', async () => {
  const calls: HubListParams[] = [];
  let now = 0;
  const store = createHubCollection(api({ getHubItems: async (params) => {
    calls.push(params ?? {});
    return page([item()]);
  } }), { now: () => now });

  await store.prefetch();
  await store.loadList({ ...course, q: '  ', sort: 'latest', view: 'all' });
  assert.equal(calls.length, 4);
  assert.deepEqual(calls[0], { module: 'course', q: undefined, sort: 'latest', mine: undefined, favorites: undefined, per_page: 12, page: 1 });

  await store.loadList({ ...search, q: ' notes ' });
  await store.loadList({ ...search, module: 'competition' });
  assert.equal(calls.length, 5);
  assert.equal(calls[4].module, undefined);
  assert.equal(calls[4].q, 'notes');
  assert.equal(store.getList({ ...search, module: 'legacy' }).items.length, 1);

  now = 59_999;
  await store.loadList(search);
  assert.equal(calls.length, 5);
  now++;
  await store.loadList(search);
  await store.loadList(search, 'refresh');
  assert.equal(calls.length, 7);
});

test('ignores superseded list and pagination responses, including errors after leaving a query', async () => {
  const first = deferred<HubListResponse>();
  const more = deferred<HubListResponse>();
  const left = deferred<HubListResponse>();
  const pages: number[] = [];
  let latestTitle = 'New';
  const store = createHubCollection(api({ getHubItems: (params) => {
    pages.push(params?.page ?? 0);
    if (params?.q) return left.promise;
    if (pages.length === 1) return first.promise;
    if (params?.page === 2) return more.promise;
    return Promise.resolve(page([item({ title: latestTitle })], { has_more: true }));
  } }));

  const old = store.loadList(course);
  await store.loadList(course, 'refresh');
  first.resolve(page([item({ title: 'Old' })]));
  await old;
  assert.equal(store.getList(course).items[0].title, 'New');

  const pagination = store.loadList(course, 'more');
  assert.equal(store.getList(course).loadingMore, true);
  latestTitle = 'Refreshed';
  await store.loadList(course, 'refresh');
  more.resolve(page([item({ id: 11 })], { page: 2 }));
  await pagination;
  assert.deepEqual(pages, [1, 1, 2, 1]);
  assert.deepEqual(store.getList(course).items.map(({ title }) => title), ['Refreshed']);
  assert.equal(store.getList(course).loadingMore, false);

  const pendingSearch = store.loadList(search);
  store.cancelList(search);
  left.reject(new Error('late search failure'));
  await pendingSearch;
  assert.equal(store.getList(search).error, '');
});

test('ignores outdated detail results after switching items and preserves newer detail fields across list reads', async () => {
  const oldDetail = deferred<HubItem>();
  const list = deferred<HubListResponse>();
  const store = createHubCollection(api({
    getHubItems: () => list.promise,
    getHubItem: (id) => id === 10 ? oldDetail.promise : Promise.resolve(item({ id, views: 12, body: 'Full text', comments: [] })),
  }));
  const pendingList = store.loadList(course);
  const old = store.loadDetail(10);
  store.cancelDetail(10);
  await store.loadDetail(11);
  oldDetail.resolve(item({ views: 99, body: 'Old detail' }));
  await old;
  list.resolve(page([item(), item({ id: 11, views: 1 })]));
  await pendingList;

  assert.equal(store.getDetail(10).item, undefined);
  assert.equal(store.getList(course).items[0].views, 1);
  assert.equal(store.getDetail(11).item?.body, 'Full text');
  assert.equal(store.getList(course).items[1], store.getDetail(11).item);
  assert.equal(store.getList(course).items[1].views, 12);
});

test('delete removes the item from every affected view and stops an in-flight prefetch from restoring it', async () => {
  const background = deferred<HubListResponse>();
  const detail = deferred<HubItem>();
  let deleted = false;
  let holdPrefetch = false;
  let now = 0;
  const store = createHubCollection(api({
    getHubItems: async (params) => {
      if (params?.module === 'club') return page([item({ module: 'club', id: 99 })]);
      if (params?.module === 'course' && !params.mine && !params.favorites && params.sort === 'latest' && holdPrefetch) {
        return background.promise;
      }
      return page(deleted ? [] : [item()]);
    },
    getHubItem: () => detail.promise,
    deleteHubItem: async () => { deleted = true; },
  }), { now: () => now });

  await store.prefetch();
  const affected = [course, mine, hot, search, favorites];
  await Promise.all(affected.map((query) => store.loadList(query)));
  affected.forEach((query) => assert.equal(store.getList(query).items.length, 1));
  now = 60_000;
  holdPrefetch = true;
  const oldPrefetch = store.prefetch();
  const oldDetail = store.loadDetail(10);
  await store.deleteItem(item());
  background.resolve(page([item()]));
  detail.resolve(item({ body: 'Deleted' }));
  await Promise.all([oldPrefetch, oldDetail]);

  for (const query of affected) {
    assert.deepEqual(store.getList(query).items, []);
    assert.equal(store.getList(query).total, 0);
    assert.equal(store.getList(query).invalidation, 1);
  }
  assert.equal(store.getDetail(10).item, undefined);
  assert.equal(store.getList(club).items[0].id, 99);
  assert.equal(store.getList(club).invalidation, 0);
  holdPrefetch = false;
  await store.loadList(course);
  assert.deepEqual(store.getList(course).items, []);
});

test('creation invalidates fresh module views and cross-module search', async () => {
  let created = false;
  const store = createHubCollection(api({
    getHubItems: async () => page(created ? [item()] : []),
    createHubItem: async () => { created = true; return item(); },
  }));
  await store.prefetch();
  const affected = [course, mine, hot, search, favorites];
  await Promise.all(affected.map((query) => store.loadList(query)));
  await store.saveItem({ module: 'course', title: 'Notes' }, undefined, [], () => {});
  assert.equal(store.getList(club).invalidation, 0);
  for (const query of affected) {
    assert.equal(store.getList(query).invalidation, 1);
    await store.loadList(query);
    assert.equal(store.getList(query).items[0].id, 10);
  }
});

test('reaction commits and rolls back on the shared entity without reverting a concurrent comment', async () => {
  const reaction = deferred<Awaited<ReturnType<Api['toggleHubReaction']>>>();
  const failedReaction = deferred<Awaited<ReturnType<Api['toggleHubReaction']>>>();
  const posted: HubComment = { id: 100, body: 'A comment', author, can_delete: true, created_at: '' };
  const store = createHubCollection(api({
    getHubItems: async () => page([item()]),
    getHubItem: async () => item({ comments: [] }),
    toggleHubReaction: (_, kind) => kind === 'like' ? reaction.promise : failedReaction.promise,
    addHubComment: async () => posted,
  }));
  await Promise.all([store.loadList(course), store.loadList(favorites), store.loadDetail(10)]);

  const liking = store.toggleReaction(10, 'like');
  assert.equal(store.getList(course).items[0].likes, 3);
  assert.equal(store.getDetail(10).item?.liked, true);
  reaction.resolve({ liked: true, likes: 4, favorited: true, favorites: 3 });
  await liking;
  assert.equal(store.getList(favorites).items[0].likes, 4);

  const unfavoriting = store.toggleReaction(10, 'favorite');
  assert.equal(store.getList(course).items[0].favorited, false);
  await store.addComment(10, { ...posted, id: -1, can_delete: false }, []);
  failedReaction.reject(new Error('reaction failed'));
  await assert.rejects(unfavoriting, /reaction failed/);
  assert.equal(store.getDetail(10).item?.favorited, true);
  assert.equal(store.getList(course).items[0].likes, 4);
  assert.equal(store.getList(course).items[0].comments_count, 1);
  assert.deepEqual(store.getDetail(10).item?.comments, [posted]);
});

test('comment rollback restores the count in every view, including when a read completes mid-write', async () => {
  const failedComment = deferred<HubComment>();
  const store = createHubCollection(api({
    getHubItems: async () => page([item()]),
    getHubItem: async () => item({ comments: [] }),
    addHubComment: () => failedComment.promise,
  }));
  await Promise.all([store.loadList(course), store.loadDetail(10)]);
  const pending = store.addComment(10, { id: -1, body: 'Draft', author, can_delete: false, created_at: '' }, []);
  await store.loadList(course, 'refresh');
  assert.equal(store.getList(course).items[0].comments_count, 1);
  assert.equal(store.getDetail(10).item?.comments?.[0].id, -1);

  failedComment.reject(new Error('comment failed'));
  await assert.rejects(pending, /comment failed/);
  assert.equal(store.getList(course).items[0].comments_count, 0);
  assert.deepEqual(store.getDetail(10).item?.comments, []);
});

test('attachment upload completes after leaving the detail, and an upload failure keeps the posted comment', async () => {
  const posted = deferred<HubComment>();
  const comment: HubComment = { id: -1, body: 'Draft', author, can_delete: false, created_at: '' };
  const uploadError = new Error('upload failed');
  let uploadId: number | undefined;
  const store = createHubCollection(api({
    getHubItem: async () => item({ comments: [] }),
    getHubItems: async () => page([item()]),
    addHubComment: () => posted.promise,
    uploadCommentFiles: async (id) => { uploadId = id; throw uploadError; },
  }));
  await store.loadDetail(10);
  const saving = store.addComment(10, comment, [new File(['text'], 'notes.txt')]);
  store.cancelDetail(10);
  await store.loadList(course);
  posted.resolve({ ...comment, id: 100, can_delete: true });

  assert.deepEqual(await saving, { attachmentError: uploadError });
  assert.equal(uploadId, 100);
  assert.equal(store.getList(course).items[0].comments_count, 1);
  assert.equal(store.getList(course).items[0].comments?.[0].id, 100);
});

test('successful unfavorite removes the item and invalidates both favorite views', async () => {
  const searchFavorites = { ...search, view: 'favorites' } as const;
  const store = createHubCollection(api({
    getHubItems: async () => page([item()]),
    toggleHubReaction: async () => ({ liked: false, likes: 2, favorited: false, favorites: 2 }),
  }));
  await Promise.all([store.loadList(course), store.loadList(favorites), store.loadList(searchFavorites)]);
  await store.toggleReaction(10, 'favorite');

  assert.equal(store.getList(course).items[0].favorited, false);
  for (const query of [favorites, searchFavorites]) {
    assert.deepEqual(store.getList(query).items, []);
    assert.equal(store.getList(query).invalidation, 1);
  }
});

test('identity events clear the collection and block old responses and draft handles', async () => {
  const data = new Map<string, string>();
  const firstList = deferred<HubListResponse>();
  const firstDetail = deferred<HubItem>();
  const reaction = deferred<Awaited<ReturnType<Api['toggleHubReaction']>>>();
  let headLoaded = false;
  const store = createHubCollection(api({
    getHubItems: async (params) => {
      if (params?.q) return firstList.promise;
      if (headLoaded) return page([item({ liked: false, can_manage: false })]);
      headLoaded = true;
      return page([item({ liked: true })]);
    },
    getHubItem: () => firstDetail.promise,
    toggleHubReaction: () => reaction.promise,
  }), { storage: {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => { data.set(key, value); },
    removeItem: (key) => { data.delete(key); },
  } });
  const draft = { title: 'Private draft', summary: '', body: '', tagsText: '', linkUrl: '', metadata: {} };
  data.set('ecic_hub_draft_course', JSON.stringify(draft));
  const unsubscribe = subscribeSessionIdentity(store.setIdentity);
  try {
    publishSessionIdentity({ id: 1, role: 'student' });
    const firstDraft = store.draft('course');
    assert.equal(firstDraft.read(), null);
    firstDraft.write(draft);
    await store.loadList(course);
    const pendingList = store.loadList(search);
    const pendingDetail = store.loadDetail(10);
    const pendingReaction = store.toggleReaction(10, 'like');

    publishSessionIdentity({ id: 2, role: 'student' });
    assert.deepEqual(store.getList(course).items, []);
    const secondDraft = store.draft('course');
    assert.equal(secondDraft.read(), null);
    secondDraft.write({ ...draft, title: 'Second draft' });
    firstDraft.write({ ...draft, title: 'Late write' });
    assert.equal(firstDraft.read(), null);
    await store.loadList(course);

    firstList.resolve(page([item({ liked: true })]));
    firstDetail.resolve(item({ liked: true, can_manage: true, comments: [] }));
    reaction.resolve({ likes: 9, liked: true, favorites: 3, favorited: true });
    await Promise.all([pendingList, pendingDetail, pendingReaction]);
    assert.deepEqual(store.getList(search).items, []);
    assert.equal(store.getDetail(10).item, undefined);
    assert.equal(store.getList(course).items[0].can_manage, false);
    assert.equal(store.getList(course).items[0].liked, false);

    publishSessionIdentity({ id: 2, role: 'admin' });
    assert.deepEqual(store.getList(course).items, []);
    assert.equal(store.draft('course').read()?.title, 'Second draft');
    publishSessionIdentity({ id: 1, role: 'student' });
    assert.deepEqual(store.draft('course').read(), draft);
    assert.equal(store.draft('club').read(), null);
  } finally {
    unsubscribe();
    publishSessionIdentity(null);
  }
});
