/* FinPilot service worker — chỉ để mở được khi mất mạng.
   Chiến lược: ưu tiên mạng (luôn lấy bản mới nhất), mất mạng thì dùng bản đã lưu.
   Không đụng tới request khác nguồn (Google Drive, giá cổ phiếu) và mọi request không phải GET.
   Dữ liệu tài chính nằm trong IndexedDB/localStorage của trình duyệt, không nằm trong cache này. */
const CACHE = 'finpilot-shell-v1.34.0'; // v1.32.2: tên cache theo phiên bản (tools/check_release.mjs kiểm tra) — đổi phiên bản là máy người dùng tự lấy bản mới, xóa cache cũ.
const ASSETS = ['./', './index.html', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png', './icons/maskable-512.png', './icons/apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('finpilot-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

function timeout(ms) { return new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms)); }

self.addEventListener('fetch', e => {
  const req = e.request; const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  const nav = req.mode === 'navigate';
  // Chỉ trang chính mới dùng chung ô './index.html'; trang khác (privacy.html…) lưu theo đúng địa chỉ.
  const shell = nav && /\/(index\.html)?$/.test(url.pathname);
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await Promise.race([fetch(req), timeout(nav ? 6000 : 8000)]);
      if (res && res.ok && res.type === 'basic') cache.put(shell ? './index.html' : req, res.clone()).catch(() => {});
      return res;
    } catch (err) {
      const hit = await cache.match(shell ? './index.html' : req, { ignoreSearch: nav });
      if (hit) return hit;
      if (shell) { const any = await cache.match('./'); if (any) return any; }
      throw err;
    }
  })());
});

// v1.29 — bấm vào thông báo nhắc: đưa app đang mở lên trước và chuyển tới đúng trang; chưa mở thì mở mới.
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || './', self.registration.scope).href;
  e.waitUntil((async () => {
    const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of list) { if (c.url.startsWith(self.registration.scope)) { await c.focus(); c.postMessage({ type: 'fp-open', url }); return; } }
    await self.clients.openWindow(url);
  })());
});
