#!/usr/bin/env node
// Kiểm tra trước khi phát hành FinPilot (không cần gói ngoài). Thoát mã 1 nếu có lỗi.
// Chạy: node tools/check_release.mjs
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { check as checkPrivacy } from './lint_privacy.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const fails = [], oks = [];
const check = (ok, okMsg, failMsg) => (ok ? oks : fails).push(ok ? okMsg : failMsg);

const html = read('index.html');
const offline = read('FinPilot_Offline.html');
const sw = read('sw.js');

// 1. Bản mở offline 1 file phải trùng khít bản PWA.
check(html === offline, 'FinPilot_Offline.html trùng khít index.html', 'FinPilot_Offline.html KHÁC index.html — chạy: cp index.html FinPilot_Offline.html');

// 2. Phiên bản & cấu trúc dữ liệu.
const ver = (html.match(/const APP_VERSION = '(\d+\.\d+\.\d+)'/) || [])[1];
const schema = Number((html.match(/const SCHEMA_VERSION = (\d+);/) || [])[1]);
check(!!ver, `APP_VERSION = ${ver}`, 'Không đọc được APP_VERSION');
check(Number.isInteger(schema) && schema >= 9, `SCHEMA_VERSION = ${schema}`, 'Không đọc được SCHEMA_VERSION');

// 3. Service worker phải đổi tên cache theo phiên bản, để máy người dùng lấy bản mới và xóa cache cũ.
const cache = (sw.match(/const CACHE = '([^']+)'/) || [])[1];
check(!!cache && cache.startsWith('finpilot-') && cache.endsWith(ver || '#'), `sw.js CACHE = ${cache}`, `sw.js CACHE (${cache}) phải là 'finpilot-shell-v${ver}'`);

// 4. Script chính hợp lệ cú pháp (biên dịch, không chạy).
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
check(scripts.length === 1, 'Có đúng 1 khối <script> chính', `Số khối <script> nội tuyến = ${scripts.length} (mong đợi 1)`);
for (const [i, code] of scripts.entries()) {
  try { new vm.Script(code, { filename: `index.html#script${i}` }); oks.push(`Script #${i} biên dịch được (${(code.length / 1024).toFixed(0)} KB)`); }
  catch (e) { fails.push(`Script #${i} lỗi cú pháp: ${e.message}`); }
}

// 5. Khối động cơ thuần có mặt đúng 1 lần.
const begins = (html.match(/@@FINENGINE:BEGIN/g) || []).length, ends = (html.match(/@@FINENGINE:END/g) || []).length;
check(begins === 1 && ends === 1, 'Khối @@FINENGINE có mặt đúng 1 lần', `Khối @@FINENGINE: BEGIN=${begins}, END=${ends}`);

// 6. Tài nguyên service worker cache phải tồn tại.
const assets = ((sw.match(/const ASSETS = \[([^\]]*)\]/) || [])[1] || '').match(/'[^']+'/g) || [];
const missing = assets.map(a => a.slice(1, -1)).filter(a => a !== './' && !fs.existsSync(path.join(ROOT, a)));
check(!missing.length, `${assets.length} tài nguyên trong sw.js đều tồn tại`, 'sw.js tham chiếu tệp không tồn tại: ' + missing.join(', '));

// 7. v1.37 — Quyền riêng tư: số chỗ ghép số tiền vào chuỗi chữ không được tăng (tools/lint_privacy.mjs).
const priv = checkPrivacy(path.join(ROOT, 'index.html'));
check(priv.ok, `Lint quyền riêng tư: ${priv.count} chỗ ghép số tiền vào chữ (mốc ${priv.baseline})`, `Số chỗ ghép số tiền vào chữ tăng ${priv.count} > mốc ${priv.baseline} — dùng C.money(...), hoặc chạy node tools/lint_privacy.mjs --update nếu cố ý`);

// 8. GitHub Pages phải phục vụ tệp nguyên bản, không chạy Jekyll: Jekyll đọc "{{ … }}" trong docs/*.md
//    như cú pháp Liquid và làm hỏng cả bản dựng (14/12–19/12/2026 site kẹt ở v1.32.1 vì lỗi này).
check(fs.existsSync(path.join(ROOT, '.nojekyll')), 'Có .nojekyll (GitHub Pages không chạy Jekyll)', 'Thiếu .nojekyll ở gốc repo — GitHub Pages sẽ chạy Jekyll và có thể hỏng bản dựng');

for (const m of oks) console.log('  ✓ ' + m);
for (const m of fails) console.log('  ✗ ' + m);
console.log(fails.length ? `\n${fails.length} lỗi — CHƯA sẵn sàng phát hành.` : '\nSẵn sàng phát hành.');
process.exit(fails.length ? 1 : 0);
