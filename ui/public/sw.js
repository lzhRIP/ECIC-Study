/* ECIC 学习库 PWA Service Worker
 * 策略刻意保守：
 * - /api/* 一律直连网络，绝不缓存（登录态与内容实时性优先）
 * - /assets/*（带内容哈希的构建产物）缓存优先，命中即离线可用
 * - 页面导航网络优先，断网时回退缓存的最后一个页面
 */
const CACHE = 'ecic-static-v1';
const ASSET_RE = /^\/assets\//;

self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  // 带哈希的静态资源：缓存优先
  if (ASSET_RE.test(url.pathname)) {
    event.respondWith(
      caches.match(req).then((hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        })
      )
    );
    return;
  }

  // 页面与其它静态文件：网络优先，断网回退缓存
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok && req.mode === 'navigate') {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req).then((hit) => hit || caches.match('/')))
  );
});
