// Kiểm thử ĐỘNG CƠ TÀI CHÍNH THUẦN (FinEngine) — không cần trình duyệt, không cài gói nào.
// Cắt khối giữa @@FINENGINE:BEGIN / @@FINENGINE:END trong index.html rồi chạy trong sandbox vm trống.
// Chạy: node --test tools/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function extractEngine(file = path.join(ROOT, 'index.html')) {
  const html = fs.readFileSync(file, 'utf8');
  const m = html.match(/\/\* @@FINENGINE:BEGIN[\s\S]*?\*\/([\s\S]*?)\/\* @@FINENGINE:END \*\//);
  if (!m) throw new Error('Không tìm thấy khối @@FINENGINE trong ' + file);
  return m[1];
}
const CODE = extractEngine();
// Sandbox trống: chỉ có built-in JS (Math, Number, JSON…). Engine tham chiếu App/Util/window… sẽ ném ReferenceError khi gọi.
const RAW = vm.runInNewContext(CODE + '\nFinEngine;', Object.create(null), { filename: 'FinEngine.js' });
// Kết quả tạo trong sandbox mang prototype của realm khác → đưa về realm chính để assert.deepEqual so đúng giá trị.
const plain = x => (x === null || typeof x !== 'object' ? x : JSON.parse(JSON.stringify(x)));
const E = Object.fromEntries(Object.entries(RAW).map(([k, v]) => [k, typeof v === 'function' ? (...a) => plain(v(...a)) : v]));

/* ----------------------------- Độ thuần ----------------------------- */
test('engine thuần: không tham chiếu DOM/App/lưu trữ/giờ hệ thống', () => {
  const body = CODE.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  const banned = ['window', 'document', 'localStorage', 'sessionStorage', 'indexedDB', 'fetch', 'App', 'Util', 'DateUtil', 'Money', 'Ledger', 'StorageService', 'Date.now', 'new Date(', 'Math.random', 'TrustedClock'];
  const hits = banned.filter(w => new RegExp('(^|[^\\w.$])' + w.replace(/[.(]/g, m => '\\' + m) + '(?![\\w$])').test(body));
  assert.deepEqual(hits, [], 'Engine dùng tham chiếu cấm: ' + hits.join(', '));
  assert.ok(Object.isFrozen(RAW), 'FinEngine phải bị đóng băng');
});

/* ----------------------------- Số liệu vàng ----------------------------- */
test('fvAnnuity: góp 1tr/tháng, 8%/năm, 10 năm', () => {
  assert.ok(Math.abs(E.fvAnnuity(1000000, 8, 10) - 182946035.18) < 0.01);
  assert.equal(E.fvAnnuity(500000, 0, 2), 12000000);
});

test('P3-T1: PMT 1 tỷ, 12%/năm, 120 tháng = 14.347.095 ₫', () => { assert.equal(E.pmt(1000000000, 12, 120), 14347095); });
test('P3-T2: PMT lãi 0% = chia đều', () => { assert.equal(E.pmt(120000000, 0, 12), 10000000); });
test('PMT biên: gốc 0, kỳ hạn 0, dữ liệu rác → 0, không NaN', () => {
  assert.equal(E.pmt(0, 10, 12), 0); assert.equal(E.pmt(100, 10, 0), 0); assert.equal(E.pmt('x', 'y', 'z'), 0); assert.equal(E.pmt(-5, 10, 12), 0);
});
test('PMT vay nhà Demo: 1,2 tỷ, 144 tháng — 7,5% / 10% / 12%', () => {
  assert.equal(E.pmt(1200000000, 7.5, 144), 12662716);
  assert.equal(E.pmt(1200000000, 10, 144), 14340939);
  assert.equal(E.pmt(1200000000, 12, 144), 15761030);
});

test('debtPayoffMonths: số tháng trả hết nợ', () => {
  assert.equal(E.debtPayoffMonths({ balance: 120000000, ratePct: 0, payment: 10000000 }), 12);
  assert.equal(E.debtPayoffMonths({ balance: 100000000, ratePct: 12, payment: 10000000 }), 11);
  assert.equal(E.debtPayoffMonths({ balance: 1200000000, ratePct: 10, payment: 14340940 }), 144);
  assert.equal(E.debtPayoffMonths({ balance: 100000000, ratePct: 12, payment: 1000000 }), null, 'trả vừa đủ lãi → không bao giờ hết');
  assert.equal(E.debtPayoffMonths({ balance: 100000000, ratePct: 12, payment: 3000000, newDebt: 2000000 }), null, 'nợ mới ăn hết phần gốc');
  assert.equal(E.debtPayoffMonths({ balance: 100000000, ratePct: 12, payment: 0 }), null);
});

const W = (o = {}) => E.waterfallTiers({ enabled: true, availableCash: 30000000, monthlyExpense: 10000000, fund: 10000000, minEmergencyMonths: 1.5, debts: [], highInterestThreshold: 10, plannedDca: 15000000, overrideActive: false, ...o });
const card = (bal = 12000000, rate = 30, hasRate = true) => ({ id: 'card', bal, rate, hasRate });

test('waterfall: thiếu quỹ dự phòng → khóa Tầng 3, ưu tiên Tầng 1', () => {
  const r = W({ debts: [card()] });
  assert.equal(r.t1.status, 'active'); assert.equal(r.t1.target, 15000000); assert.equal(r.t1.shortfall, 5000000);
  assert.equal(r.t2.status, 'waiting'); assert.equal(r.t2.shortfall, 12000000);
  assert.equal(r.t3.status, 'locked'); assert.equal(r.t3.safeDcaAmount, 0);
  assert.equal(r.afterGates, 13000000, 'tiền còn lại sau 2 tầng (≙ "rawSafeDCA" của PRD) = 30 − 5 − 12');
  assert.deepEqual(r.route, { toTier1: 5000000, toTier2: 0, toTier3: 0, leftover: 25000000 });
  assert.equal(r.priority, 1);
});
test('waterfall: đủ dự phòng, còn nợ lãi cao → Tầng 2', () => {
  const r = W({ fund: 20000000, debts: [card()] });
  assert.equal(r.t1.status, 'passed'); assert.equal(r.t2.status, 'active'); assert.equal(r.t3.status, 'locked');
  assert.deepEqual(r.route, { toTier1: 0, toTier2: 12000000, toTier3: 0, leftover: 18000000 }); assert.equal(r.priority, 2);
});
test('waterfall: mở khóa → DCA an toàn = min(kế hoạch, tiền sau các tầng)', () => {
  const r = W({ fund: 20000000 });
  assert.equal(r.t3.status, 'unlocked'); assert.equal(r.t3.safeDcaAmount, 15000000);
  assert.deepEqual(r.route, { toTier1: 0, toTier2: 0, toTier3: 15000000, leftover: 15000000 }); assert.equal(r.priority, 3);
  assert.equal(W({ fund: 20000000, availableCash: 9000000 }).t3.safeDcaAmount, 9000000);
});
test('waterfall: nợ chưa ghi lãi suất / dưới ngưỡng không vào Tầng 2', () => {
  assert.equal(W({ fund: 20000000, debts: [card(12000000, 0, false)] }).t2.status, 'passed');
  assert.equal(W({ fund: 20000000, debts: [card(12000000, 30)], highInterestThreshold: 40 }).t2.status, 'passed');
});
test('waterfall: avalanche — lãi cao trước, cùng lãi thì dư nợ lớn trước; giữ nguyên object truyền vào', () => {
  const a = { id: 'a', bal: 5, rate: 20, hasRate: true }, b = { id: 'b', bal: 9, rate: 30, hasRate: true }, c = { id: 'c', bal: 7, rate: 20, hasRate: true };
  const r = RAW.waterfallTiers({ enabled: true, availableCash: 30000000, monthlyExpense: 10000000, fund: 20000000, minEmergencyMonths: 1.5, debts: [a, b, c], highInterestThreshold: 10, plannedDca: 15000000, overrideActive: false });
  assert.deepEqual(r.t2.debts.map(x => x.id), ['b', 'c', 'a']); assert.equal(r.t2.debts[0], b, 'phải trả lại chính object truyền vào');
});
test('waterfall: tắt tháp / mở khóa thủ công / chưa có chi tiêu', () => {
  const off = W({ enabled: false, debts: [card()] }); assert.equal(off.t3.status, 'off'); assert.equal(off.priority, 0);
  assert.equal(W({ debts: [card()], overrideActive: true }).t3.status, 'override');
  const nd = W({ monthlyExpense: 0 }); assert.equal(nd.t1.status, 'nodata'); assert.equal(nd.t1.months, null); assert.equal(nd.t1.shortfall, 0);
  assert.equal(W({ monthlyExpense: NaN }).t1.status, 'nodata');
});
test('waterfall: tiền khả dụng âm không làm tuyến tiền âm', () => {
  const r = W({ availableCash: -3000000, fund: 20000000 });
  assert.equal(r.freeCashFlow, 0); assert.deepEqual(r.route, { toTier1: 0, toTier2: 0, toTier3: 0, leftover: 0 }); assert.equal(r.afterGates, 0);
});

/* ------------- Tương đương với mã cũ (v1.32.1) trên dữ liệu ngẫu nhiên — chép NGUYÊN VĂN logic cũ ------------- */
function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
const legacy = {
  fv(monthly, ratePct, years) { const i = ratePct / 100 / 12, n = Math.round(years * 12); return i ? monthly * ((Math.pow(1 + i, n) - 1) / i) : monthly * n; },
  months(remaining, rate, pay, newDebt) {
    let months = null; let b = remaining; const r = rate / 100 / 12;
    for (let n = 1; n <= 600; n++) { const princ = pay - b * r - newDebt; if (princ <= 0) break; b -= princ; if (b <= 0) { months = n; break; } }
    return months;
  },
  tiers({ enabled, availableCash, monthly, fund, minMonths, debts, threshold, planned, ov }) {
    const freeCashFlow = Math.max(0, availableCash);
    const target1 = Math.round(minMonths * monthly); const months1 = monthly > 0 ? fund / monthly : null; const shortfall1 = monthly > 0 ? Math.max(0, target1 - fund) : 0;
    const t1 = { status: !monthly ? 'nodata' : shortfall1 > 0 ? 'active' : 'passed', target: target1, months: months1, shortfall: shortfall1 };
    const ds = debts.map(x => ({ ...x })).filter(x => x.bal > 0 && x.hasRate && x.rate >= threshold).sort((a, b) => b.rate - a.rate || b.bal - a.bal);
    const shortfall2 = ds.reduce((s, x) => s + x.bal, 0); const t1ok = t1.status !== 'active';
    const t2 = { status: !ds.length ? 'passed' : t1ok ? 'active' : 'waiting', ids: ds.map(x => x.id), shortfall: shortfall2 };
    const afterGates = Math.max(0, availableCash - shortfall1 - shortfall2); const safe = Math.min(planned, afterGates); const gatesOpen = t1ok && t2.status === 'passed';
    const t3 = { status: !enabled ? 'off' : gatesOpen ? 'unlocked' : ov ? 'override' : 'locked', safeDcaAmount: gatesOpen ? safe : 0 };
    let rest = freeCashFlow; const toTier1 = Math.min(rest, shortfall1); rest -= toTier1; const toTier2 = t1ok ? Math.min(rest, shortfall2) : 0; rest -= toTier2; const toTier3 = gatesOpen ? Math.min(rest, planned) : 0; rest -= toTier3;
    const priority = !enabled ? 0 : t1.status === 'active' ? 1 : t2.status === 'active' ? 2 : 3;
    return { t1, t2, t3, route: { toTier1, toTier2, toTier3, leftover: rest }, priority };
  }
};

test('tương đương mã cũ: fvAnnuity & debtPayoffMonths (2.000 bộ ngẫu nhiên)', () => {
  const R = rng(20261219);
  for (let k = 0; k < 2000; k++) {
    const m = Math.round(R() * 2e7), rate = Math.round(R() * 300) / 10, y = Math.round(R() * 40);
    assert.equal(E.fvAnnuity(m, rate, y), legacy.fv(m, rate, y));
    const bal = Math.round(R() * 2e9), pay = Math.round(R() * 4e7), nd = R() < 0.3 ? Math.round(R() * 5e6) : 0;
    assert.equal(E.debtPayoffMonths({ balance: bal, ratePct: rate, payment: pay, newDebt: nd }), pay > 0 ? legacy.months(bal, rate, pay, nd) : null);
  }
});

test('tương đương mã cũ: waterfallTiers (2.000 bộ ngẫu nhiên)', () => {
  const R = rng(1321);
  const pick = a => a[Math.floor(R() * a.length)];
  for (let k = 0; k < 2000; k++) {
    const debts = Array.from({ length: Math.floor(R() * 5) }, (_, i) => ({ id: 'd' + i, bal: pick([0, Math.round(R() * 5e8)]), rate: pick([0, 5, 10, 18, 30, Math.round(R() * 400) / 10]), hasRate: R() < 0.8 }));
    const inp = { enabled: R() < 0.85, availableCash: Math.round((R() - 0.15) * 3e8), monthly: pick([0, Math.round(R() * 6e7)]), fund: Math.round(R() * 4e8), minMonths: pick([1, 1.5, 3, 6, 12]), debts, threshold: pick([0, 10, 15, 40]), planned: pick([0, Math.round(R() * 3e7)]), ov: R() < 0.2 };
    const got = E.waterfallTiers({ enabled: inp.enabled, availableCash: inp.availableCash, monthlyExpense: inp.monthly, fund: inp.fund, minEmergencyMonths: inp.minMonths, debts: inp.debts, highInterestThreshold: inp.threshold, plannedDca: inp.planned, overrideActive: inp.ov });
    const want = legacy.tiers(inp);
    assert.deepEqual({ t1: { status: got.t1.status, target: got.t1.target, months: got.t1.months, shortfall: got.t1.shortfall }, t2: { status: got.t2.status, ids: got.t2.debts.map(x => x.id), shortfall: got.t2.shortfall }, t3: got.t3, route: got.route, priority: got.priority }, want, `bộ #${k}`);
  }
});
