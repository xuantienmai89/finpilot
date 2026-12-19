// Lint quyền riêng tư (v1.37) — chặn thêm số tiền ghép thẳng vào chuỗi chữ.
//
// Số tiền nên hiển thị bằng C.money(...) (thẻ <span class="money">, bị làm mờ khi bật "Ẩn số tiền").
// Ghép `${Money.format(x)}` vào câu chữ thì chỉ còn lưới an toàn MoneyMask che lúc chạy.
// Có chỗ cần chữ thuần (Gói cho Claude, thông báo hệ thống, CSV, thuộc tính title…), nên lint này
// không đòi về 0 mà làm kiểu "bánh cóc": số chỗ ghép KHÔNG được tăng so với mốc trong
// tools/privacy_baseline.json. Cố ý thêm (ví dụ thêm dòng vào Gói cho Claude): chạy
//   node tools/lint_privacy.mjs --update
// và ghi lý do trong commit. Giảm được thì cũng nên --update để khóa mốc thấp hơn.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASELINE = path.join(ROOT, 'tools', 'privacy_baseline.json');

/** Tìm `${ … Money.format( … }` / `${ … Money.compact( … }` trong template string. Trả về [{line, text}]. */
export function scan(text) {
  const out = []; const lines = String(text).split('\n');
  const RE = /\$\{[^}]*\bMoney\.(?:format|compact)\(/g;
  lines.forEach((l, i) => { const m = l.match(RE); if (m) for (let k = 0; k < m.length; k++) out.push({ line: i + 1, text: l.trim().slice(0, 140) }); });
  return out;
}

export function check(file = path.join(ROOT, 'index.html')) {
  const hits = scan(fs.readFileSync(file, 'utf8'));
  const base = fs.existsSync(BASELINE) ? JSON.parse(fs.readFileSync(BASELINE, 'utf8')) : { count: Infinity };
  return { count: hits.length, baseline: base.count, ok: hits.length <= base.count, hits };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = check();
  if (process.argv.includes('--update')) {
    fs.writeFileSync(BASELINE, JSON.stringify({ count: r.count, note: 'Số chỗ ghép Money.format/compact vào template string trong index.html. Chỉ được giảm; tăng phải có lý do (xem tools/lint_privacy.mjs).' }, null, 2) + '\n');
    console.log(`Đã ghi mốc: ${r.count}`);
  } else if (r.ok) console.log(`✓ Quyền riêng tư: ${r.count} chỗ ghép số tiền vào chữ (mốc ${r.baseline}).`);
  else {
    console.error(`✗ Số chỗ ghép số tiền vào chữ tăng: ${r.count} > mốc ${r.baseline}. Dùng C.money(...) thay vì \${Money.format(...)} trong giao diện.`);
    console.error('  Nếu cố ý (chữ thuần cho Gói Claude, CSV…): node tools/lint_privacy.mjs --update và ghi lý do trong commit.');
    process.exit(1);
  }
}
