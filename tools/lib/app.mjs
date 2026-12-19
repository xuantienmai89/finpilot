// Bộ chạy FinPilot trong Chromium (Playwright) cho kiểm thử mức ứng dụng.
// - Phục vụ thư mục repo qua HTTP cục bộ (IndexedDB hoạt động như bản thật).
// - Cố định đồng hồ (mặc định 19/12/2026 10:00 giờ VN) để kết quả tất định.
// - Chặn mọi request khác nguồn (giá cổ phiếu, Google) — kiểm thử không dùng mạng.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const FIXED_NOW = '2026-12-19T10:00:00+07:00';
export const TODAY = '2026-12-19';

/** Trả về module playwright, hoặc null nếu máy không cài (khi đó test mức app được bỏ qua). */
export function loadPlaywright() {
  try { return createRequire(path.join(ROOT, 'x.js'))('playwright'); } catch (e) { return null; }
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.txt': 'text/plain; charset=utf-8' };

export function serve() {
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    let p = decodeURIComponent(u.pathname); if (p.endsWith('/')) p += 'index.html';
    const file = path.join(ROOT, path.normalize(p).replace(/^([/\\])+/, ''));
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}/` })));
}

/**
 * Mở app, chờ khởi động xong. Trả { browser, page, errors, close }.
 * errors: lỗi console/pageerror thu được (test nên kỳ vọng rỗng).
 */
export async function openApp({ now = FIXED_NOW, hash = '' } = {}) {
  const pw = loadPlaywright(); if (!pw) throw new Error('Không có playwright');
  const { server, url } = await serve();
  const browser = await pw.chromium.launch();
  const context = await browser.newContext({ serviceWorkers: 'block', locale: 'vi-VN', timezoneId: 'Asia/Ho_Chi_Minh' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  const origin = new URL(url).origin;
  await page.route('**/*', r => (new URL(r.request().url()).origin === origin ? r.continue() : r.abort()));
  await page.clock.setFixedTime(new Date(now));
  await page.goto(url + 'index.html' + (hash ? '#/' + hash : ''));
  await page.waitForFunction(() => window.FinPilot && window.FinPilot._internal.App.state, null, { timeout: 15000 });
  const close = async () => { await browser.close(); server.close(); };
  return { browser, page, errors, close };
}
