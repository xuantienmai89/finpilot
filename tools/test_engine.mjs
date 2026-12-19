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

/* ======================= v1.33 — Phase 1: dòng tiền (Golden Tests phần D) ======================= */
const TR = 1e6; // 1 triệu
const flat = (e, f, fin = 0) => [{ essential: e, flexible: f, financial: fin }, { essential: e, flexible: f, financial: fin }, { essential: e, flexible: f, financial: fin }];

test('P1-T1 · runway sinh tồn 8,0 / sinh hoạt 4,8', () => {
  const r = E.burnRates({ months: flat(15 * TR, 10 * TR), liquid: 120 * TR, debtService: 0, sinkingMonthly: 0 });
  assert.equal(r.survivalRunwayMonths, 8.0); assert.equal(r.livingRunwayMonths, 4.8);
});
test('P1-T1b · nghĩa vụ trả nợ 10tr kéo runway sinh tồn xuống 4,8', () => {
  const r = E.burnRates({ months: flat(15 * TR, 10 * TR), liquid: 120 * TR, debtService: 10 * TR });
  assert.equal(r.survivalRunwayMonths, 4.8); assert.equal(r.livingRunwayMonths, 4.8); assert.equal(r.survivalBurn, 25 * TR);
});
test('P1-T1c · phí bảo hiểm 24tr/năm thành chi chìm 2tr/tháng', () => {
  const sink = E.sinkingMonthly({ docs: [{ amount: 24 * TR, repeat: 12 }, { amount: 5 * TR, repeat: 0 }] });
  assert.equal(sink, 2 * TR);
  const r = E.burnRates({ months: flat(15 * TR, 10 * TR), liquid: 120 * TR, sinkingMonthly: sink });
  assert.equal(r.survivalRunwayMonths, 7.1); assert.equal(r.livingRunwayMonths, 4.4);
  assert.equal(E.sinkingMonthly({ docs: [], oneOffTotal: 12 * TR, oneOffMonths: 12 }), TR);
});
test('burnRates: chưa có tháng nào → null, không NaN', () => {
  const r = E.burnRates({ months: [], liquid: 50 * TR, debtService: 5 * TR });
  assert.equal(r.status, 'no_data'); assert.equal(r.survivalRunwayMonths, null); assert.equal(r.livingRunwayMonths, null);
  assert.equal(E.burnRates({ months: flat(0, 0), liquid: 10, debtService: 5e6, sinkingMonthly: 1e6 }).status, 'no_data'); // không có khoản chi nào → chưa đủ dữ liệu
  assert.equal(E.burnRates({ months: flat(10, 0), liquid: -500 }).survivalRunwayMonths, 0); // thanh khoản âm → 0 tháng
});

test('P1-T2 · DTI 30,0 · DSCR 2,33', () => {
  const r = E.healthRatios({ netIncome: 50 * TR, essential: 15 * TR, debtService: 15 * TR, thresholds: { maxDtiPct: 30, minDscr: 1.5 } });
  assert.equal(r.dtiPct, 30.0); assert.equal(r.dscr, 2.33); assert.equal(r.dtiStatus, 'within'); assert.equal(r.dscrStatus, 'within');
  assert.equal(E.healthRatios({ netIncome: 50 * TR, essential: 15 * TR, debtService: 15 * TR, thresholds: { maxDtiPct: 25, minDscr: 3 } }).dtiStatus, 'above');
});
test('P1-T2b · chưa ký IPS → không có trạng thái', () => {
  const r = E.healthRatios({ netIncome: 50 * TR, essential: 15 * TR, debtService: 15 * TR, thresholds: { maxDtiPct: null, minDscr: null } });
  assert.equal(r.dtiStatus, null); assert.equal(r.dscrStatus, null); assert.equal(r.dtiPct, 30.0);
});
test('P1-T3 / T3b · không nợ; không thu nhập', () => {
  const a = E.healthRatios({ netIncome: 40 * TR, essential: 10 * TR, debtService: 0 });
  assert.equal(a.dtiPct, 0); assert.equal(a.dscr, null);
  const b = E.healthRatios({ netIncome: 0, essential: 10 * TR, debtService: 5 * TR, thresholds: { maxDtiPct: 35 } });
  assert.equal(b.dtiPct, null); assert.equal(b.dtiStatus, 'no_income');
  for (const v of Object.values(b)) assert.ok(v === null || typeof v !== 'number' || Number.isFinite(v));
});

test('P1-T4 · thẻ lãi null không vào Tầng 2 → giữ 12tr trả thẻ', () => {
  const split = E.cardSplit({ balance: 12 * TR, cycleKnown: false });
  const cr = E.cardReserve({ cards: [{ id: 'c', include: true, ...split }], tier2DebtIds: [], scheduledDebtIds: [] });
  assert.equal(cr.total, 12 * TR);
  const effective = 30 * TR - cr.total; assert.equal(effective, 18 * TR);
  const w = E.waterfallTiers({ enabled: true, availableCash: effective, monthlyExpense: 10 * TR, fund: 10 * TR, minEmergencyMonths: 1.5, debts: [{ id: 'c', bal: split.interestBearing, rate: 0, hasRate: false }], highInterestThreshold: 10, plannedDca: 15 * TR, overrideActive: false });
  assert.equal(w.t1.shortfall, 5 * TR); assert.equal(w.t2.shortfall, 0); assert.equal(w.afterGates, 13 * TR); assert.equal(w.t3.safeDcaAmount, 0);
});
test('P1-T6 · chống đếm trùng: thẻ quá hạn 30% đã ở Tầng 2 thì không giữ thêm', () => {
  const split = E.cardSplit({ balance: 12 * TR, cycleKnown: true, overdueRemaining: 12 * TR });
  assert.deepEqual(split, { interestBearing: 12 * TR, notYetDue: 0, cycleKnown: true });
  const w = E.waterfallTiers({ enabled: true, availableCash: 30 * TR, monthlyExpense: 10 * TR, fund: 10 * TR, minEmergencyMonths: 1.5, debts: [{ id: 'c', bal: split.interestBearing, rate: 30, hasRate: true }], highInterestThreshold: 10, plannedDca: 15 * TR, overrideActive: false });
  const cr = E.cardReserve({ cards: [{ id: 'c', include: true, ...split }], tier2DebtIds: w.t2.debts.map(x => x.id) });
  assert.equal(cr.total, 0); assert.equal(w.afterGates, 13 * TR);
});
test('P1-T6b (engine) · thẻ trả đủ: chi trong kỳ không vào Tầng 2 mà vào dự phòng trả thẻ', () => {
  const split = E.cardSplit({ balance: 4.5 * TR, cycleKnown: true, overdueRemaining: 0 });
  assert.equal(split.interestBearing, 0); assert.equal(split.notYetDue, 4.5 * TR);
  const w = E.waterfallTiers({ enabled: true, availableCash: 100 * TR, monthlyExpense: 10 * TR, fund: 50 * TR, minEmergencyMonths: 1.5, debts: [{ id: 'c', bal: split.interestBearing, rate: 30, hasRate: true }], highInterestThreshold: 10, plannedDca: 8 * TR, overrideActive: false });
  assert.equal(w.t2.debts.length, 0); assert.equal(w.t3.status, 'unlocked');
  assert.equal(E.cardReserve({ cards: [{ id: 'c', ...split }] }).total, 4.5 * TR);
});
test('P1-T7 · thẻ đã có lịch trả định kỳ → không giữ thêm; bỏ chọn → không giữ', () => {
  const split = E.cardSplit({ balance: 12 * TR, cycleKnown: false });
  assert.equal(E.cardReserve({ cards: [{ id: 'c', include: true, ...split }], scheduledDebtIds: ['c'] }).total, 0);
  const x = E.cardReserve({ cards: [{ id: 'c', include: false, ...split }] });
  assert.equal(x.total, 0); assert.equal(x.items[0].reason, 'excluded');
});

test('P1-T5 / T5b · động cơ tài sản ròng', () => {
  assert.deepEqual(E.netWorthAttribution({ nwStart: 1000 * TR, nwEnd: 1010 * TR, income: 50 * TR, expense: 25 * TR, marketDelta: -15 * TR }),
    { delta: 10 * TR, savings: 25 * TR, market: -15 * TR, unexplained: 0, needsReconcile: false });
  const b = E.netWorthAttribution({ nwStart: 1000 * TR, nwEnd: 1010 * TR, income: 50 * TR, expense: 25 * TR, marketDelta: -5 * TR });
  assert.equal(b.unexplained, -10 * TR); assert.equal(b.needsReconcile, true);
  assert.equal(E.netWorthAttribution({ nwStart: null, nwEnd: 1 }), null);
});

test('P1-T8 · nghĩa vụ trả nợ theo hợp đồng = PMT khi chưa nhập số hợp đồng', () => {
  const r = E.debtService({ debts: [{ id: 'home', balance: 1.2e9, interestRate: 7.5, termMonths: 144, monthsElapsed: 0 }] });
  assert.equal(r.items[0].amount, 12662716); assert.equal(r.items[0].source, 'pmt');
  const c = E.debtService({ debts: [{ id: 'home', balance: 1.2e9, interestRate: 7.5, termMonths: 144, monthsElapsed: 0, contractualPayment: 13e6 }] });
  assert.deepEqual(c.items[0], { debtId: 'home', amount: 13e6, source: 'contract' });
  const card = E.debtService({ debts: [{ id: 'cc', isCard: true, balance: 20e6, minPaymentPct: 5 }, { id: 'cc2', isCard: true, balance: 9e6, historyTotal: 27e6, historyMonths: 3 }] });
  assert.deepEqual(card.items, [{ debtId: 'cc', amount: 1e6, source: 'card_min' }, { debtId: 'cc2', amount: 0, source: 'unknown' }]);
  assert.equal(card.unknown, 1);
  const hist = E.debtService({ debts: [{ id: 'p', balance: 50e6, historyTotal: 9e6, historyMonths: 3 }, { id: 'z', balance: 0, historyTotal: 9e6, historyMonths: 3 }] });
  assert.deepEqual(hist, { total: 3e6, items: [{ debtId: 'p', amount: 3e6, source: 'history' }], unknown: 0 });
});
test('P1-T9 · trả trước hạn không làm đổi nghĩa vụ (adapter loại prepay khỏi historyTotal; PMT không phụ thuộc lịch sử)', () => {
  const base = { id: 'p', balance: 300e6, historyTotal: 15e6, historyMonths: 3 };
  assert.equal(E.debtService({ debts: [base] }).total, 5e6);
  const pmtA = E.debtService({ debts: [{ id: 'h', balance: 1e9, interestRate: 8, termMonths: 120, monthsElapsed: 12 }] }).total;
  assert.ok(pmtA > 0);
});

test('P1-T10 · dự báo 90 ngày: điểm thấp nhất 04/01/2027 còn 3,6tr', () => {
  const ev = [];
  for (const m of ['2027-01', '2027-02', '2027-03']) { ev.push({ date: m + '-01', amount: -10 * TR }, { date: m + '-05', amount: 55 * TR }, { date: m + '-10', amount: -18 * TR }); }
  ev.push({ date: '2026-12-10', amount: -999 * TR }); // trước hôm nay → bỏ qua
  const f = E.forecast90({ startLiquid: 20 * TR, today: '2026-12-28', events: ev, dailyOut: 0.8 * TR, days: 90, livingBurn: 25 * TR });
  assert.deepEqual({ date: f.minPoint.date, balance: f.minPoint.balance }, { date: '2027-01-04', balance: 3600000 });
  assert.equal(f.negativeFrom, null); assert.equal(f.days.length, 90);
  assert.equal(f.days[0].date, '2026-12-28'); assert.equal(f.days[89].date, '2027-03-27'); assert.equal(f.minPoint.months, 0.1);
  const g = E.forecast90({ startLiquid: 1 * TR, today: '2026-12-28', events: [], dailyOut: 0.5 * TR, days: 5 });
  assert.equal(g.negativeFrom, '2026-12-30'); // 1tr − 0,5 − 0,5 = 0 (chưa âm) → âm từ ngày thứ 3
  assert.equal(E.forecast90({ today: 'x' }), null);
});
test('ngày ISO thuần: khứ hồi 1900–2100 khớp Date UTC', () => {
  let z = E.isoToDays('1900-01-01');
  for (let i = 0; i < 73415; i += 7) { const iso = E.daysToIso(z + i); assert.equal(E.isoToDays(iso), z + i); assert.equal(new Date((z + i) * 864e5).toISOString().slice(0, 10), iso); }
  assert.equal(E.daysToIso(E.isoToDays('2028-02-28') + 1), '2028-02-29');
});

/* ----------------------------- Phase 2 (v1.34): danh mục như một quỹ ----------------------------- */
const fl = (...a) => a.map(([d, m, terminal]) => ({ d, amount: m * TR, ...(terminal ? { terminal: true } : {}) }));
test('P2-T1 · XIRR 1 năm tròn: −100tr → +115tr = 15,00%', () => {
  const r = E.xirr(fl(['2025-01-01', -100], ['2026-01-01', 115]));
  assert.equal(r.status, 'ok'); assert.ok(Math.abs(r.xirrPct - 15) <= 0.01, String(r.xirrPct)); assert.equal(r.holdingDays, 365);
});
test('P2-T2 · XIRR hai lần nạp = 16,19% (PRD gốc ghi 16,32 là sai)', () => {
  const f = fl(['2025-01-01', -50], ['2025-07-02', -50], ['2026-01-01', 112]);
  const r = E.xirr(f); assert.equal(r.status, 'ok'); assert.ok(Math.abs(r.xirrPct - 16.19) <= 0.05, String(r.xirrPct));
  // thứ tự đầu vào không quan trọng
  assert.equal(E.xirr(f.slice().reverse()).xirrPct, r.xirrPct);
});
test('P2-T3 / T3b · dưới 30 ngày: too_short; dưới 1 năm: không niên hóa', () => {
  const a = E.xirr(fl(['2026-12-01', -100], ['2026-12-19', 105]));
  assert.equal(a.status, 'too_short'); assert.equal(a.holdingDays, 18); assert.equal(a.xirrPct, null);
  const b = E.xirr(fl(['2026-06-02', -100], ['2026-12-19', 105]));
  assert.equal(b.status, 'under_1y'); assert.equal(b.xirrPct, null); assert.equal(b.periodReturnPct, 5); assert.equal(b.holdingDays, 200);
  assert.ok(b.annualizedHintPct > 9 && b.annualizedHintPct < 10, String(b.annualizedHintPct));
  assert.equal(E.xirr([]).status, 'no_data'); assert.equal(E.xirr(fl(['2026-01-01', -1])).status, 'no_data');
});
test('P2-T3c · đối chứng gửi tiết kiệm 5,5% ≈ 104,1tr; thực tế 112tr, chênh +7,9tr', () => {
  const c = E.counterfactual(fl(['2025-01-01', -50], ['2025-07-02', -50], ['2026-01-01', 112, true]), 5.5);
  assert.ok(Math.abs(c.fv - 104.1 * TR) <= 0.05 * TR, String(c.fv)); assert.equal(c.actual, 112 * TR); assert.equal(c.contributed, 100 * TR);
  assert.ok(Math.abs(c.diff - 7.9 * TR) <= 0.05 * TR, String(c.diff)); assert.equal(c.asOf, '2026-01-01');
});
test('totalReturn · thị giá + đã chốt + cổ tức − phí', () => {
  const r = E.totalReturn({ marketValue: 66 * TR, costBasis: 56.5 * TR, realizedPL: 2 * TR, dividends: 0.6 * TR, fees: 0.1 * TR });
  assert.equal(r.unrealized, 9.5 * TR); assert.equal(r.total, 12 * TR); assert.equal(r.priceOnly, 11.4 * TR); assert.ok(Math.abs(r.pctOfCost - 21.24) < 0.01);
  assert.equal(E.totalReturn({ marketValue: 5 }).pctOfCost, null);
});
test('P2-T4 · rót tiền mới vào lớp thiếu: A 0, B 20tr; sau rót A 58,3% B 41,7%', () => {
  const r = E.rebalanceWithNewCash({ layers: [{ key: 'A', value: 70 * TR }, { key: 'B', value: 30 * TR }], targets: { A: 50, B: 50 }, band: 5, newCash: 20 * TR });
  const by = Object.fromEntries(r.rows.map(x => [x.key, x]));
  assert.equal(by.A.suggestedAdd, 0); assert.equal(by.B.suggestedAdd, 20 * TR);
  assert.equal(Math.round(by.A.afterPct * 10) / 10, 58.3); assert.equal(Math.round(by.B.afterPct * 10) / 10, 41.7);
  assert.equal(by.A.outOfBand, true); assert.equal(r.isTargetSumValid, true);
});
test('P2-T4b · Σ gợi ý rót = tiền mới tuyệt đối (phần dư làm tròn dồn đúng)', () => {
  const r = E.rebalanceWithNewCash({ layers: [{ key: 'A', value: 33 * TR }, { key: 'B', value: 33 * TR }, { key: 'C', value: 34 * TR }], targets: { A: 33.3, B: 33.3, C: 33.4 }, newCash: 10 * TR });
  assert.equal(r.rows.reduce((s, x) => s + x.suggestedAdd, 0), 10000000); assert.equal(r.allocated, 10000000);
  for (const x of r.rows) assert.ok(Number.isInteger(x.suggestedAdd) && x.suggestedAdd >= 0);
  // tiền mới lớn hơn tổng thiếu hụt → phần thừa chia theo mục tiêu, vẫn khớp tuyệt đối
  const big = E.rebalanceWithNewCash({ layers: [{ key: 'A', value: 1 }, { key: 'B', value: 2 }, { key: 'C', value: 3 }], targets: { A: 20, B: 30, C: 45 }, newCash: 7777777 });
  assert.equal(big.allocated, 7777777); assert.equal(big.isTargetSumValid, false); assert.equal(big.targetSum, 95);
  // lô 100 cp cho lớp tăng trưởng: phần lẻ sang phòng thủ
  const lot = E.rebalanceWithNewCash({ layers: [{ key: 'growth', value: 0 }, { key: 'defensive', value: 50 * TR }], targets: { growth: 50, defensive: 50 }, newCash: 10 * TR, lot: { layer: 'growth', unit: 2.6 * TR, to: 'defensive' } });
  const g = lot.rows.find(x => x.key === 'growth'); assert.equal(g.suggestedAdd, 7.8 * TR); assert.equal(lot.lot.moved, 2.2 * TR); assert.equal(lot.allocated, 10 * TR);
  assert.deepEqual(E.rebalanceWithNewCash({ layers: [{ key: 'A', value: 1 }], targets: {}, newCash: 5 }).rows, []);
});
test('P2-T5 / T5b · tập trung theo mã và ngành; ngưỡng null → không cảnh báo', () => {
  const holdings = [{ symbol: 'FPT', value: 40 * TR }, { symbol: 'MBB', value: 20 * TR }, { symbol: 'MBB', value: 10 * TR }, { symbol: 'TCB', value: 30 * TR }];
  const sectorOf = { FPT: 'Công nghệ', MBB: 'Ngân hàng', TCB: 'Ngân hàng' };
  const c = E.concentration({ holdings, sectorOf, netWorth: 500 * TR, limits: { maxSingleStockPct: 25, maxSingleSectorPct: 40, maxSingleStockPctNW: null } });
  assert.deepEqual(c.alerts.filter(a => a.kind === 'stock').map(a => [a.symbol, a.pct]), [['FPT', 40], ['MBB', 30], ['TCB', 30]]);
  assert.deepEqual(c.alerts.filter(a => a.kind === 'sector').map(a => [a.sector, a.pct]), [['Ngân hàng', 60]]);
  assert.equal(c.symbols[0].pctNW, 8); assert.equal(c.total, 100 * TR);
  const n = E.concentration({ holdings, sectorOf, netWorth: 500 * TR, limits: { maxSingleStockPct: null, maxSingleSectorPct: null, maxSingleStockPctNW: null } });
  assert.deepEqual(n.alerts, []);
  const nw = E.concentration({ holdings, sectorOf: s => (s === 'FPT' ? 'Công nghệ' : ''), netWorth: 200 * TR, limits: { maxSingleStockPctNW: 15 } });
  assert.deepEqual(nw.alerts.map(a => [a.kind, a.symbol, a.pct]), [['stock_nw', 'FPT', 20]]); assert.deepEqual(nw.unassigned.sort(), ['MBB', 'TCB']);
});

/* ----------------------------- Phase 3 (v1.35): phòng mô phỏng của CFO ----------------------------- */
const T0 = '2026-12-19';
const promoLoan = (o = {}) => ({ id: 'L', name: 'Vay nhà', balance: 1200 * TR, remainingMonths: 144, rateType: 'promo_then_floating', interestRate: 7.5, promoRate: 7.5, promoEndDate: T0, refRate: 6.5, margin: 3.5, ...o });
test('P3-T1 / T2 · PMT', () => {
  assert.equal(E.pmt(1e9, 12, 120), 14347095); assert.equal(E.pmt(120 * TR, 0, 12), 10 * TR);
  const a = E.amortize(1e9, 12, 120); assert.equal(a.months, 120); assert.ok(a.cleared); assert.ok(Math.abs(a.rows[0].payment - 14347094.84) < 0.01);
  assert.ok(a.rows[119].balance < 1e-3);
});
test('P3-T3 / T3b · mất thu nhập dùng chi sinh tồn (gồm trả nợ); không thâm hụt → null, không Infinity', () => {
  assert.deepEqual((({ deficit, survivalMonths, cashAfter, status }) => ({ deficit, survivalMonths, cashAfter, status }))(E.incomeShock({ netIncome: 40 * TR, survivalBurn: 25 * TR, liquid: 100 * TR, dropPct: 100, months: 6 })),
    { deficit: 25 * TR, survivalMonths: 4, cashAfter: -50 * TR, status: 'deficit' });
  const b = E.incomeShock({ netIncome: 50 * TR, survivalBurn: 25 * TR, liquid: 100 * TR, dropPct: 20, months: 6 });
  assert.equal(b.deficit, 0); assert.equal(b.survivalMonths, null); assert.equal(b.status, 'no_deficit'); assert.equal(b.cashAfter, 100 * TR);
});
test('ratePath · ưu đãi rồi thả nổi; isPastPromo = today > promoEndDate', () => {
  const R = E.ratePath(promoLoan({ promoEndDate: '2027-06-30' }), T0);
  assert.deepEqual(R.path, [{ from: T0, ratePct: 7.5, source: 'promo' }, { from: '2027-07-01', ratePct: 10, source: 'reset' }]); assert.equal(R.isPastPromo, false);
  assert.equal(E.ratePath(promoLoan({ promoEndDate: T0 }), T0).isPastPromo, false);
  const past = E.ratePath(promoLoan({ promoEndDate: '2026-12-18' }), T0); assert.equal(past.isPastPromo, true); assert.deepEqual(past.path, [{ from: T0, ratePct: 10, source: 'reset' }]);
  assert.deepEqual(E.ratePath({ rateType: 'fixed', interestRate: 9 }, T0).path, [{ from: T0, ratePct: 9, source: 'fixed' }]);
  const unk = E.ratePath(promoLoan({ refRate: null, promoEndDate: '2027-06-30' }), T0); assert.equal(unk.resetKnown, false); assert.equal(unk.path.length, 1);
});
test('P3-T5 · hết ưu đãi: 12.662.716 → 14.340.939, tăng 1.678.223/tháng', () => {
  const r = E.rateReset({ debts: [promoLoan()], today: T0 });
  assert.equal(r.items.length, 1); const x = r.items[0];
  assert.deepEqual([x.oldPayment, x.newPayment, x.delta, x.date, x.daysUntil], [12662716, 14340939, 1678223, '2026-12-20', 1]);
  // còn 6 tháng ưu đãi: dư nợ tại ngày tái định giá nhỏ hơn, kỳ còn lại 138
  const y = E.rateReset({ debts: [promoLoan({ promoEndDate: '2027-06-19' })], today: T0 }).items[0];
  assert.equal(y.monthsAtReset, 138); assert.ok(y.balanceAtReset < 1200 * TR && y.newPayment > y.oldPayment);
  assert.equal(E.rateReset({ debts: [{ ...promoLoan(), rateType: 'fixed' }], today: T0 }).items.length, 0);
});
test('P3-T6 · lãi +2% sau tái định giá → 15.761.030; DTI/DSCR mới', () => {
  const r = E.rateShock({ debts: [{ ...promoLoan(), payment: 12662716 }, { id: 'C', isCard: true, payment: 225000 }], bumpPct: 2, applyTo: 'floating', netIncome: 55 * TR, essential: 15 * TR, today: T0 });
  assert.equal(r.items[0].newPayment, 15761030); assert.equal(r.newDebtService, 15761030 + 225000); assert.equal(r.debtService, 12662716 + 225000);
  assert.equal(r.newDti, Math.round((15761030 + 225000) / 55e6 * 1000) / 10); assert.equal(r.newDscr, Math.round(40e6 / (15761030 + 225000) * 100) / 100);
  const fixed = E.rateShock({ debts: [{ ...promoLoan(), rateType: 'fixed', interestRate: 10, payment: 14340939 }], bumpPct: 2, applyTo: 'floating', netIncome: 55 * TR, today: T0 });
  assert.equal(fixed.items.length, 0); assert.equal(fixed.newDebtService, 14340939);
  const all = E.rateShock({ debts: [{ ...promoLoan(), rateType: 'fixed', interestRate: 10, payment: 14340939 }], bumpPct: 2, applyTo: 'all', netIncome: 55 * TR, today: T0 });
  assert.equal(all.items[0].newPayment, 15761030);
});
test('marketCrash / combined · tỷ trọng mới và độ lệch so với mục tiêu', () => {
  const m = E.marketCrash({ layers: { reserve: 100 * TR, growth: 100 * TR }, shocks: { growth: -35 }, netWorth: 500 * TR, targets: { reserve: 50, growth: 50 } });
  assert.equal(m.loss, 35 * TR); assert.equal(m.netWorthAfter, 465 * TR); assert.equal(m.nwDropPct, 7);
  const g = m.rows.find(r => r.key === 'growth'); assert.equal(g.after, 65 * TR); assert.equal(g.weightAfter, 39.39); assert.equal(g.driftAfter, -10.61); assert.equal(g.driftBefore, 0);
  const u = E.marketCrash({ layers: { growth: 100 * TR, use: 900 * TR }, shocks: { growth: -50, use: -10 }, netWorth: 1000 * TR, targets: { growth: 100 }, weightKeys: ['growth'] });
  assert.equal(u.loss, 140 * TR); assert.equal(u.rows.find(r => r.key === 'growth').weightAfter, 100); assert.equal(u.rows.find(r => r.key === 'use').weightAfter, null);
  const c = E.combined({ income: { netIncome: 40 * TR, survivalBurn: 25 * TR, liquid: 100 * TR, dropPct: 100, months: 6 }, market: { layers: { growth: 10 }, shocks: { growth: -50 }, netWorth: 10 },
    rate: { debts: [{ ...promoLoan(), payment: 12662716 }], bumpPct: 0, netIncome: 40 * TR, today: T0 } });
  assert.equal(c.extraDebtService, 1678223); assert.equal(c.income.deficit, 25 * TR + 1678223); assert.equal(c.market.loss, 5);
});
test('P3-T4 · mua 100tr tiền mặt: chi phí cơ hội 10 năm, tháng tiết kiệm, cờ quỹ dự phòng — không có verdict', () => {
  const r = E.bigPurchase({ price: 100 * TR, mode: 'cash', expectedReturnPct: 10, inflationPct: 4, monthlySavings: 20 * TR, liquid: 150 * TR, survivalBurn: 15 * TR, emergencyTargetMonths: 6, netIncome: 55 * TR, debtService: 0 });
  assert.equal(r.opportunityCost10Y.nominal, 259374246); assert.ok(Math.abs(r.opportunityCost10Y.real - 175223947) <= 2, String(r.opportunityCost10Y.real));
  assert.equal(r.savingsMonthsConsumed, 5); assert.equal(r.emergencyAfter, 50 * TR); assert.equal(r.safeDcaPausedMonths, 2);
  assert.deepEqual(r.flags.map(f => f.id), ['breaches_emergency']); assert.equal(r.flags[0].limit, 90 * TR); assert.equal('verdict' in r, false);
  assert.equal(r.effectiveAprPct, null); assert.equal(r.survivalRunwayAfter, 3.3);
});
test('P3-T7 · trả góp 0% có phí 3% trả trước → APR thực ≈ 5,66%', () => {
  const r = E.bigPurchase({ price: 30 * TR, mode: 'loan', months: 12, ratePct: 0, feePct: 3, monthlySavings: 10 * TR, liquid: 100 * TR, survivalBurn: 10 * TR, emergencyTargetMonths: 3, netIncome: 40 * TR, debtService: 10 * TR, maxDtiPct: 30 });
  assert.equal(r.monthlyPayment, 2.5 * TR); assert.equal(r.fee, 900000); assert.ok(Math.abs(r.effectiveAprPct - 5.66) <= 0.05, String(r.effectiveAprPct));
  assert.equal(r.newDtiPct, 31.3); assert.deepEqual(r.flags.map(f => f.id), ['breaches_dti']); assert.equal(r.emergencyAfter, 99.1 * TR);
});
test('P3-T8 · trả trước 200tr, phạt 2%, giữ tiền trả: tất toán kỳ 105, tiết kiệm lãi ≈ 361,5tr, IRR ≈ 9,81%', () => {
  const debt = { balance: 1200 * TR, remainingMonths: 144, rateType: 'fixed', interestRate: 10, prepayPenaltySteps: [{ untilDate: '2027-06-30', pct: 2 }, { untilDate: '2028-06-30', pct: 1 }] };
  const r = E.prepayVsInvest({ debt, prepay: 200 * TR, today: T0, expectedReturnPct: 12, riskPremiumPct: 1.5 });
  assert.equal(r.penalty, 4 * TR); assert.equal(r.penaltyPct, 2); assert.deepEqual(r.nextPenaltyDrop, { date: '2027-07-01', pct: 1 });
  assert.ok(Math.abs(r.interestSaved - 361504724) <= 1000, String(r.interestSaved));
  assert.equal(r.monthsNew, 105); assert.equal(r.monthsSaved, 39); assert.ok(Math.abs(r.prepayIrrPct - 9.81) <= 0.05, String(r.prepayIrrPct));
  assert.equal(r.hurdlePct, 10.5); assert.equal(r.favorsPrepay, false); assert.ok(r.breakEvenRatePct > 10.5 && r.breakEvenRatePct < 11.5, String(r.breakEvenRatePct));
  const t = E.prepayVsInvest({ debt, prepay: 200 * TR, today: T0, mode: 'keepTerm', expectedReturnPct: 8 });
  assert.equal(t.monthsNew, 144); assert.ok(t.paymentAfter < t.paymentBefore); assert.equal(t.favorsPrepay, true);
  assert.equal(E.penaltyAt(debt.prepayPenaltySteps, '2028-07-01').pct, 0);
});
test('P3-T9 · trả trước làm thủng quỹ dự phòng → liquidityGuard.ok = false, không gợi ý trả trước', () => {
  const debt = { balance: 1200 * TR, remainingMonths: 144, rateType: 'fixed', interestRate: 10 };
  const r = E.prepayVsInvest({ debt, prepay: 200 * TR, today: T0, expectedReturnPct: 8, penaltyPct: 2, liquid: 250 * TR, survivalBurn: 30 * TR, emergencyTargetMonths: 6 });
  assert.equal(r.liquidityGuard.ok, false); assert.equal(r.liquidityGuard.liquidAfter, 46 * TR); assert.equal(r.favorsPrepay, false);
  assert.ok(r.prepayIrrPct >= 8, 'IRR vẫn cao hơn ngưỡng — chính guard chặn');
  // khoản vay ưu đãi: lịch trả theo lãi tương lai → tiết kiệm lãi lớn hơn so với giả định giữ lãi ưu đãi cả kỳ
  const promo = E.prepayVsInvest({ debt: promoLoan({ promoEndDate: '2027-12-31' }), prepay: 200 * TR, today: T0 });
  const flat = E.prepayVsInvest({ debt: { balance: 1200 * TR, remainingMonths: 144, interestRate: 7.5 }, prepay: 200 * TR, today: T0 });
  assert.ok(promo.interestSaved > flat.interestSaved);
});

/* ----------------------------- Phase 4 (v1.36) ----------------------------- */
// Bộ quy tắc thuế mặc định lấy NGUYÊN VĂN từ index.html (hằng TAX_RULES_DEFAULT, dữ liệu thuần) để test đúng thứ app dùng.
const TAX = (() => { const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'); const m = html.match(/const TAX_RULES_DEFAULT = (\[[\s\S]*?\n\]);/); if (!m) throw new Error('Không thấy TAX_RULES_DEFAULT'); return plain(vm.runInNewContext('(' + m[1] + ')', Object.create(null))); })();
const PG = { debts: 1200000000, essentialMonthly: 18000000, dependents: 1, coverageYears: 5, educationGoals: 0, liquidAssets: 0, investable: 0, policies: [{ policyKind: 'term', coverage: 1500000000, annualPremium: 28000000 }], annualIncome: 660000000 };

test('P4-T1/T1b/T1c: lỗ hổng bảo vệ theo người phụ thuộc, trừ tài sản sẵn có', () => {
  const a = E.protectionGap(PG); assert.equal(a.need, 2280000000); assert.equal(a.lifeGap, 780000000); assert.equal(a.premiumToIncomePct, 4.2); assert.equal(a.premiumStatus, null, 'chưa có ngưỡng → không phán xét');
  const b = E.protectionGap({ ...PG, dependents: 0 }); assert.equal(b.need, 1200000000); assert.equal(b.lifeGap, 0);
  const c = E.protectionGap({ ...PG, liquidAssets: 100000000, investable: 200000000 }); assert.equal(c.have, 1740000000); assert.equal(c.lifeGap, 540000000);
  const d = E.protectionGap({ ...PG, maxPremiumPct: 4, policies: [...PG.policies, { policyKind: 'ilp', coverage: 300000000, annualPremium: 40000000 }, { policyKind: 'health', coverage: 0, annualPremium: 5000000 }] });
  assert.equal(d.premiumStatus, 'above'); assert.equal(d.ilpSharePct, 54.8); assert.equal(d.ilpHeavy, true); assert.equal(d.healthCovered, true); assert.equal(d.deathCover, 1800000000);
  assert.equal(E.protectionGap({ ...PG, policies: [{ ...PG.policies[0], active: false }] }).deathCover, 0, 'hợp đồng hết hạn không tính');
});

test('P4-T2/T2b/T2c/T2d: thuế TNCN theo bộ quy tắc và tháng, 2 trần bảo hiểm riêng', () => {
  const t2 = E.vnPIT({ monthlyGross: 40000000, dependents: 0, rules: TAX, monthISO: '2026-03' });
  assert.deepEqual([t2.ruleSetId, t2.insurance, t2.taxable, t2.monthlyTax, t2.net], ['vn_2026', 4200000, 20300000, 1530000, 34270000]);
  const t2b = E.vnPIT({ monthlyGross: 60000000, dependents: 1, rules: TAX, monthISO: '2026-07' });
  assert.deepEqual([t2b.bhxhBhyt, t2b.bhtn, t2b.insurance, t2b.taxable, t2b.monthlyTax, t2b.net], [4807000, 600000, 5407000, 32893000, 3078600, 51514400]);
  const before = E.vnPIT({ monthlyGross: 60000000, dependents: 1, rules: TAX, monthISO: '2026-06' }); assert.equal(before.bhxhBhyt, 4446000, 'trần 46,8tr trước 01/7/2026');
  const t2c = E.vnPIT({ monthlyGross: 40000000, dependents: 0, rules: TAX, monthISO: '2025-11' });
  assert.deepEqual([t2c.ruleSetId, t2c.monthlyTax, t2c.net], ['vn_2020', 3310000, 32490000]);
  assert.equal(E.pickTaxRules(TAX, '2025-11').id, 'vn_2020'); assert.equal(E.pickTaxRules(TAX, '2026-03').id, 'vn_2026'); assert.equal(E.pickTaxRules(TAX, '2019-05').id, 'vn_2020');
  assert.equal(E.vnPIT({ monthlyGross: 10000000, rules: TAX, monthISO: '2026-12' }).monthlyTax, 0);
  assert.equal(E.vnPIT({ monthlyGross: 40000000, rules: [], monthISO: '2026-12' }), null);
});

test('P4: đòn bẩy giảm thuế — người phụ thuộc, hưu trí tự nguyện, quyết toán thu nhập vãng lai', () => {
  const L = E.pitLevers({ monthlyGross: 40000000, dependents: 0, rules: TAX, monthISO: '2026-12', casualIncomeAnnual: 20000000 });
  assert.deepEqual(L.map(x => [x.id, x.monthly, x.annual]), [['dependent', 620000, 7440000], ['pension', 100000, 1200000], ['settlement', null, 0]]);
  // Lương thấp (chưa chịu thuế): khấu trừ 10% vãng lai được hoàn gần hết khi quyết toán.
  const low = E.pitLevers({ monthlyGross: 15000000, rules: TAX, monthISO: '2026-12', casualIncomeAnnual: 20000000 }).find(x => x.id === 'settlement');
  assert.equal(low.withheld, 2000000); assert.equal(low.annual, 2000000, 'giảm trừ còn dư hấp thụ hết thu nhập vãng lai → hoàn đủ');
});

test('P4: con số tự do tài chính — mốc, tiến độ, số năm theo lợi suất thực', () => {
  const r = E.fiNumber({ annualSpend: 300000000, swrPct: 4, investable: 1000000000, monthlySavings: 20000000, realReturnPct: 4 });
  assert.deepEqual([r.target, r.progressPct, r.status], [7500000000, 13.3, 'on_track']); assert.ok(r.yearsToFI > 15 && r.yearsToFI < 18, String(r.yearsToFI));
  assert.equal(E.fiNumber({ annualSpend: 300000000, investable: 8000000000 }).status, 'reached');
  assert.deepEqual([E.fiNumber({ annualSpend: 0 }).status, E.fiNumber({ annualSpend: 300000000, investable: 0, monthlySavings: 0, realReturnPct: 0 }).yearsToFI], ['no_data', null]);
});

test('P4-T3 (engine): sanitizeFreeText không để lọt số tiền — mẫu thật + fuzz 200 chuỗi', () => {
  const BAD = /\d[\d.,]*\s*(k|nghìn|tr|triệu|tỷ|đ|₫|vnd)\b/i;
  for (const s of ['Mua nhà 3 tỷ', 'Vay anh Nam 200tr', 'Không mua quá 50 triệu/lần', 'lương 55.000.000đ', '500k ăn sáng', 'trả 3 kỳ', '1,5 TR', '12 VND', '7₫']) {
    const o = E.sanitizeFreeText(s); assert.doesNotMatch(o, BAD, s + ' → ' + o); assert.doesNotMatch(o, /\d{4,}/);
  }
  assert.equal(E.sanitizeFreeText('Không ăn ngoài quá 3 bữa/tuần, giữ 50% lương'), 'Không ăn ngoài quá 3 bữa/tuần, giữ 50% lương', 'số nhỏ không phải tiền giữ nguyên');
  let seed = 12345; const rnd = n => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  const parts = ['1', '25', '3.000', '4,5', '999', ' ', '  ', 'k', 'K', 'tr', 'TR', 'triệu', 'tỷ', 'đ', 'Đ', '₫', 'vnd', 'nghìn', 'a', 'ỳ', 'ận', 'i', '.', ',', '/', '\n', 'mua ', 'nhà', '%'];
  for (let i = 0; i < 200; i++) { let s = ''; const n = 3 + rnd(14); for (let j = 0; j < n; j++) s += parts[rnd(parts.length)]; const o = E.sanitizeFreeText(s, 400); assert.doesNotMatch(o, BAD, JSON.stringify(s) + ' → ' + JSON.stringify(o)); }
});

test('P4: rankAdvice — nghiêm trọng trước, rồi lĩnh vực theo thứ tự cố vấn; bỏ việc đã làm / tạm ẩn', () => {
  const it = (id, area, severity, dueDate) => ({ id, area, severity, dueDate });
  const items = [it('tax1', 'tax', 'info'), it('inv', 'invest', 'important'), it('reset', 'debt', 'important', '2027-02-01'), it('emerg', 'liquidity', 'important'), it('prot', 'protection', 'important'), it('neg', 'liquidity', 'critical'), it('old', 'data', 'info')];
  const r = E.rankAdvice(items, { done: { old: '2026-12-01' }, snoozed: { prot: '2027-01-01', tax1: '2026-12-01' }, today: '2026-12-19' });
  assert.deepEqual(r.top.map(x => x.id), ['neg', 'emerg', 'reset']);
  assert.deepEqual(r.rest.map(x => x.id), ['inv', 'tax1'], 'tạm ẩn đã hết hạn thì hiện lại');
  assert.deepEqual(r.done.map(x => x.id), ['old']); assert.deepEqual(r.snoozed.map(x => [x.id, x.snoozedUntil]), [['prot', '2027-01-01']]);
});

/* ----------------------------- v1.37: retirementPlan (một mô hình cho FI + nghỉ hưu) ----------------------------- */
// Bản tham chiếu: công thức danh nghĩa của Planner.retire v1.30 (đã xóa khỏi app). Mô hình mới tính theo giá hôm nay phải cho cùng kết quả.
function oldRetire(b, o) {
  const age = o.age, R = Math.max(o.retire, age), L = Math.max(o.life, R + 1), inf = o.inf / 100, g = o.raise / 100, r = o.ret / 100, rp = o.retPost / 100;
  const need0 = Math.max(0, b.me * 12 * o.spend / 100 - (o.pension || 0) * 12); const N = R - age;
  const draw = k => need0 * Math.pow(1 + inf, k);
  const pvNeed = k => { let pv = 0; for (let j = 0; j < L - (age + k); j++) pv += draw(k + j) / Math.pow(1 + rp, j); return pv; };
  const real = (v, k) => v / Math.pow(1 + inf, k);
  let bal = b.investable, depleteAge = null; const rows = [];
  for (let k = 0; k <= L - age; k++) {
    rows.push(real(bal, k));
    if (k < N) bal = bal * (1 + r) + b.add * 12 * Math.pow(1 + g, k);
    else if (k < L - age) { if (depleteAge === null && bal < draw(k)) depleteAge = age + k; bal = Math.max(0, bal - draw(k)) * (1 + rp); }
  }
  const balR = rows[N] * Math.pow(1 + inf, N);
  return { balRReal: rows[N], nestReal: real(pvNeed(N), N), gapReal: real(pvNeed(N) - balR, N), depleteAge };
}
test('P5-T4 retirementPlan: tính theo giá hôm nay khớp công thức danh nghĩa cũ (Planner.retire)', () => {
  for (const c of [
    { b: { investable: 500e6, add: 15e6, me: 30e6 }, o: { age: 35, retire: 60, life: 85, inf: 4, raise: 5, ret: 8, retPost: 6, spend: 80, pension: 5e6 } },
    { b: { investable: 2e9, add: 0, me: 40e6 }, o: { age: 50, retire: 55, life: 90, inf: 3.5, raise: 0, ret: 6, retPost: 5, spend: 100, pension: 0 } },
    { b: { investable: 100e6, add: 5e6, me: 20e6 }, o: { age: 30, retire: 62, life: 80, inf: 4, raise: 4, ret: 4, retPost: 4, spend: 70, pension: 8e6 } }]) {
    const ref = oldRetire(c.b, c.o);
    const x = E.retirementPlan({ investable: c.b.investable, monthlySavings: c.b.add, annualSpend: c.b.me * 12, inflationPct: c.o.inf, returnPct: c.o.ret, returnPostPct: c.o.retPost, raisePct: c.o.raise,
      age: c.o.age, retireAge: c.o.retire, lifeAge: c.o.life, spendPct: c.o.spend, pensionMonthly: c.o.pension }).retire;
    assert.ok(Math.abs(x.balanceAtRetire - ref.balRReal) <= 2, `balance ${x.balanceAtRetire} vs ${ref.balRReal}`);
    assert.ok(Math.abs(x.nest - ref.nestReal) <= 2, `nest ${x.nest} vs ${ref.nestReal}`);
    assert.ok(Math.abs(x.gap - ref.gapReal) <= 3, `gap ${x.gap} vs ${ref.gapReal}`);
    assert.equal(x.depleteAge, ref.depleteAge);
  }
});
test('P5-T4 retirementPlan: FI và nghỉ hưu dùng chung một đường tích lũy; thiếu tuổi thì không phán nghỉ hưu', () => {
  const base = { investable: 1e9, monthlySavings: 20e6, annualSpend: 300e6, swrPct: 4, inflationPct: 4, returnPct: 8, raisePct: 4 };
  const a = E.retirementPlan(base);
  assert.equal(a.fi.target, 7500000000); assert.equal(a.fi.progressPct, 13.3); assert.equal(a.retire, null, 'không có tuổi → không dự phóng nghỉ hưu');
  // tự kiểm đường FI theo năm, lợi suất thực Fisher, để dành giữ sức mua, gửi cuối năm (quy về giá hôm nay)
  const rr = 1.08 / 1.04 - 1; let b = 1e9, k = 0; while (true) { const nb = b * (1 + rr) + 240e6 / 1.04; if (nb >= 7.5e9) { assert.equal(a.fi.yearsToFI, Math.round((k + (7.5e9 - b) / (nb - b)) * 10) / 10); break; } b = nb; k++; }
  assert.equal(a.fi.realReturnPct, 3.8);
  const r = E.retirementPlan({ ...base, age: 35, retireAge: 60 });
  assert.equal(r.retire.fiAge, 35 + Math.ceil(a.fi.yearsToFI), 'mốc FI ở thẻ nghỉ hưu = mốc ở thẻ FI');
  assert.deepEqual(r.fi, a.fi, 'thêm tuổi không đổi kết quả FI');
  assert.equal(E.retirementPlan({ ...base, annualSpend: 0, age: 35, retireAge: 60 }).fi.status, 'no_data');
  assert.equal(E.retirementPlan({ ...base, investable: 8e9 }).fi.yearsToFI, 0);
  assert.equal(E.retirementPlan({ ...base, monthlySavings: 0, returnPct: 4, investable: 1e8 }).fi.status, 'not_reached');
});

test('P6-T1 (engine): khép vòng cố vấn — điều kiện đạt, so trước/sau không quy công, mốc chốt số 30/60 ngày, mốc nhắc 30/7/1', () => {
  assert.equal(E.metricMet(0, { op: '<=', value: 0 }), true); assert.equal(E.metricMet(5.9, { op: '>=', value: 6 }), false);
  assert.equal(E.metricMet(null, { op: '>=', value: 6 }), null, 'thiếu số → không đoán'); assert.equal(E.metricMet(3, null), null); assert.equal(E.metricMet(3, { op: '==', value: 3 }), null);
  assert.deepEqual(E.outcomeChange(4500000, 0, 'down'), { delta: -4500000, dir: 'better' });
  assert.deepEqual(E.outcomeChange(2.9, 2.5, 'up'), { delta: -0.3999999999999999, dir: 'worse' });
  assert.equal(E.outcomeChange(10, 10.02, 'up', 0.05).dir, 'same'); assert.equal(E.outcomeChange(null, 3, 'up'), null);
  assert.deepEqual(E.dueCheckpoints('2026-11-19', '2026-12-18'), [], '29 ngày: chưa đến mốc');
  assert.deepEqual(E.dueCheckpoints('2026-11-19', '2026-12-19'), ['d30']);
  assert.deepEqual(E.dueCheckpoints('2026-10-01', '2026-12-19'), ['d30', 'd60'], 'mở app trễ: chốt cả hai mốc');
  assert.deepEqual(E.dueCheckpoints('2026-10-01', '2026-12-19', { d30: { value: 1, on: '2026-11-01' } }), ['d60'], 'mốc đã chốt thì thôi');
  assert.deepEqual(E.dueCheckpoints(undefined, '2026-12-19'), []);
  const T = '2026-12-19';
  assert.equal(E.adviceReminder({ severity: 'critical' }, T), 'now');
  assert.equal(E.adviceReminder({ severity: 'important' }, T), null, 'việc quan trọng không có hạn: không nhắc');
  assert.equal(E.adviceReminder({ severity: 'info', dueDate: '2026-12-20' }, T), null, '"nên biết" không nhắc');
  assert.deepEqual(['2027-02-02', '2027-01-18', '2026-12-26', '2026-12-20', '2026-12-19', '2026-12-01'].map(d => E.adviceReminder({ severity: 'important', dueDate: d }, T)), [null, '30', '7', '1', '1', '1']);
  assert.equal(E.adviceReminder({ severity: 'critical', dueDate: '2027-01-10' }, T), '30');
});

/* ---------------- v1.39 — Nghỉ hưu kiểu Việt Nam & dải rủi ro ---------------- */
// Bản chép BHXH_RULES_DEFAULT (index.html) — test app P7-T3 kiểm bản trong app cho cùng kết quả.
const BHXH = { id: 'vn_bhxh_2025', source: 'Luật BHXH 41/2024/QH15', reviewedAt: '2026-12-19',
  age: { m: { baseYear: 2021, preMonths: 720, baseMonths: 723, stepMonths: 3, capMonths: 744 }, f: { baseYear: 2021, preMonths: 660, baseMonths: 664, stepMonths: 4, capMonths: 720 } },
  minYears: 15, rate: { m: { baseYears: 20, basePct: 45, stepPct: 2, maxPct: 75, lowYears: 15, lowBasePct: 40, lowStepPct: 1 }, f: { baseYears: 15, basePct: 45, stepPct: 2, maxPct: 75 } },
  lumpSum: { m: 35, f: 30, factor: 0.5, factorAfter: 2 }, salaryCap: 50600000 };

test('P7-T1 (engine): tuổi nghỉ hưu theo lộ trình — khớp bảng Phụ lục I NĐ 135/2020/NĐ-CP', () => {
  // [giới, tháng sinh, tuổi nghỉ (năm, tháng), tháng bắt đầu hưởng lương hưu] — chép từ Phụ lục I.
  const cases = [
    ['m', '1961-01', 60, 3, '2021-05'], ['m', '1961-09', 60, 3, '2022-01'], ['m', '1961-10', 60, 6, '2022-05'], ['m', '1965-07', 61, 9, '2027-05'],
    ['f', '1966-01', 55, 4, '2021-06'], ['f', '1966-08', 55, 4, '2022-01'], ['f', '1966-09', 55, 8, '2022-06'], ['f', '1970-01', 57, 4, '2027-06'],
    ['f', '1970-09', 57, 8, '2028-06'], ['f', '1975-04', 59, 8, '2035-01'], ['f', '1975-05', 60, 0, '2035-06']];
  for (const [g, b, y, mo, pym] of cases) {
    const r = E.vnRetireAge({ gender: g, birthYM: b, rules: BHXH });
    assert.deepEqual([r.years, r.months, r.pensionYM], [y, mo, pym], `${g} ${b}`);
  }
  // Sau lộ trình: nam 62, nữ 60 tròn; trước 2021: 60 / 55.
  assert.deepEqual(E.vnRetireAge({ gender: 'm', birthYM: '1990-06', rules: BHXH }), { ageMonths: 744, years: 62, months: 0, retireYM: '2052-06', pensionYM: '2052-07' });
  assert.equal(E.vnRetireAge({ gender: 'f', birthYM: '1992-12', rules: BHXH }).pensionYM, '2053-01');
  assert.equal(E.vnRetireAge({ gender: 'm', birthYM: '1959-03', rules: BHXH }).years, 60);
  assert.equal(E.vnRetireAge({ gender: 'x', birthYM: '1990-01', rules: BHXH }), null);
  assert.equal(E.vnRetireAge({ gender: 'm', birthYM: '1990-13', rules: BHXH }), null);
  assert.equal(E.vnRetireAge({ gender: 'm', birthYM: '1990-01', rules: { age: { m: { baseYear: 2021 } } } }), null, 'quy tắc hỏng → null, không đoán');
});

test('P7-T2 (engine): lương hưu BHXH — Điều 64, 66 khoản 1, 68 và tháng lẻ (Điều 5 khoản 6)', () => {
  const P = (g, y, s = 20e6, extra = {}) => E.bhxhPension({ gender: g, birthYM: '1990-06', contribYears: y, avgSalary: s, rules: BHXH, ...extra });
  // Nữ: 45% ứng 15 năm, +2%/năm, tối đa 75% ở 30 năm.
  assert.deepEqual([15, 20, 30, 35].map(y => P('f', y).ratePct), [45, 55, 75, 75]);
  // Nam: 45% ứng 20 năm, +2%/năm, tối đa 75% ở 35 năm; 15–<20 năm: 40% + 1%/năm.
  assert.deepEqual([15, 17, 19, 20, 25, 35, 40].map(y => P('m', y).ratePct), [40, 42, 44, 45, 55, 75, 75]);
  // Tháng lẻ: 1–6 tháng = nửa năm, 7–11 tháng = một năm.
  assert.deepEqual([20 + 1 / 12, 20.5, 20 + 7 / 12].map(E.bhxhRateYears), [20.5, 20.5, 21]);
  assert.equal(P('m', 20 + 3 / 12).ratePct, 46); assert.equal(P('f', 15 + 8 / 12).ratePct, 47);
  // Dưới 15 năm tròn (14 năm 11 tháng): chưa đủ điều kiện, không làm tròn lên.
  const s = P('f', 14 + 11 / 12); assert.equal(s.eligible, false); assert.equal(s.monthly, 0); assert.equal(s.yearsShort, 1); assert.equal(s.reason, 'min_years');
  // Mức hưởng = tỷ lệ × bình quân; trần 20 lần mức tham chiếu.
  const a = P('m', 30, 20e6); assert.equal(a.monthly, 13000000); assert.equal(a.lumpSum, 0);
  const c = P('m', 30, 80e6); assert.equal(c.capped, true); assert.equal(c.avgUsed, 50600000); assert.equal(c.monthly, Math.round(50600000 * 0.65));
  // Trợ cấp một lần: nam 38 năm → 3 năm vượt × 0,5 = 1,5 tháng lương; nữ 33,5 năm → 3,5 × 0,5.
  assert.equal(P('m', 38).lumpSum, 30000000); assert.equal(P('f', 33.5).lumpSum, 35000000);
  // Đóng tiếp 2 năm sau tuổi nghỉ (đã vượt ngưỡng): 2 năm đó tính ×2.
  assert.equal(P('m', 38, 20e6, { yearsAfterLegal: 2 }).lumpSum, 20e6 * (1 * 0.5 + 2 * 2));
  assert.equal(a.pensionYM, '2052-07'); assert.deepEqual(a.retireAgeLegal, { years: 62, months: 0 }); assert.equal(a.pensionAgeExact, 62.08);
  assert.equal(P('m', -1), null); assert.equal(P('m', 20, null), null);
});

test('P7-T4 (engine): retirementPlan ba giai đoạn — bắc cầu trước lương hưu, không đổi khi không có lương hưu', () => {
  const base = { investable: 2e9, monthlySavings: 15e6, annualSpend: 300e6, inflationPct: 4, returnPct: 8, returnPostPct: 6, age: 40, retireAge: 55, lifeAge: 85, spendPct: 100 };
  const a = E.retirementPlan(base).retire;
  const z = E.retirementPlan({ ...base, pension: { startAge: 62.08, monthly: 0, lumpSum: 0 } }).retire;
  assert.deepEqual(z.rows, a.rows, 'lương hưu 0 → giống hệt bản cũ'); assert.equal(z.bridge, null);
  const b = E.retirementPlan({ ...base, pension: { startAge: 62.08, monthly: 10e6, lumpSum: 0 } }).retire;
  assert.equal(b.bridge.years, 7.1); assert.equal(b.bridge.fromAge, 55); assert.equal(b.pensionStartAge, 62.08);
  // Năm 55–61: rút đủ 300tr; năm 62 (bắt đầu hưởng ở 62,08): lương hưu tính 0,92 năm; từ 63: rút 300tr − 120tr.
  assert.equal(b.flows[15], -300e6); assert.equal(b.flows[21], -300e6); assert.equal(b.flows[22], -Math.round(300e6 - 120e6 * 0.92)); assert.equal(b.flows[23], -180e6);
  const rp = 1.06 / 1.04 - 1; let need = 0; for (let j = 0; j < 7; j++) need += 300e6 / Math.pow(1 + rp, j); need += (300e6 - 120e6 * 0.92) / Math.pow(1 + rp, 7);
  assert.ok(Math.abs(b.bridge.need - need) <= 1, 'bắc cầu = hiện giá các khoản rút trước khi có lương hưu');
  assert.ok(b.nest < a.nest && b.nest > b.bridge.need, 'lương hưu giảm số cần có nhưng không giảm phần bắc cầu');
  assert.deepEqual(b.rows.slice(0, 16), a.rows.slice(0, 16), 'giai đoạn tích lũy không đổi');
  // Nghỉ đúng/ sau tuổi hưởng: không có bắc cầu.
  assert.equal(E.retirementPlan({ ...base, retireAge: 63, pension: { startAge: 62.08, monthly: 10e6 } }).retire.bridge, null);
  // Trợ cấp một lần cộng vào năm bắt đầu hưởng.
  const l = E.retirementPlan({ ...base, pension: { startAge: 62.08, monthly: 10e6, lumpSum: 50e6 } }).retire;
  assert.equal(l.flows[22], b.flows[22] + 50e6);
});

test('P7-T5 (engine): Monte Carlo có seed — tái lập, phân vị có thứ tự, độ biến động 0 trùng đường tất định', () => {
  const r1 = E.prng(42), r2 = E.prng(42); const s1 = Array.from({ length: 5 }, r1), s2 = Array.from({ length: 5 }, r2);
  assert.deepEqual(s1, s2); assert.ok(s1.every(x => x >= 0 && x < 1)); assert.notDeepEqual(Array.from({ length: 5 }, E.prng(43)), s1);
  const plan = E.retirementPlan({ investable: 2e9, monthlySavings: 15e6, annualSpend: 300e6, inflationPct: 4, returnPct: 8, returnPostPct: 6, age: 40, retireAge: 55, lifeAge: 85, spendPct: 100 }).retire;
  const means = plan.flows.map((_, k) => (k < plan.years ? 8 : 6));
  const q = { start: 2e9, years: plan.flows.length, meanPcts: means, inflationPct: 4, flows: plan.flows, paths: 1000, seed: 7 };
  const A = E.simulate({ ...q, volPct: 15 }), B = E.simulate({ ...q, volPct: 15 });
  assert.deepEqual(A, B, 'cùng seed → cùng kết quả'); assert.notDeepEqual(E.simulate({ ...q, volPct: 15, seed: 8 }).p50, A.p50);
  assert.equal(A.p10.length, plan.rows.length); assert.ok(A.p10.every((v, i) => v <= A.p50[i] && A.p50[i] <= A.p90[i]));
  assert.ok(A.p90[plan.years] - A.p10[plan.years] > 0, 'có biến động thì có dải');
  assert.ok(!('success' in A) && !('probability' in A), 'không trả "xác suất thành công"');
  const Z = E.simulate({ ...q, volPct: 0, paths: 10 });
  plan.rows.forEach((r, i) => assert.ok(Math.abs(Z.p50[i] - r.balance) <= 5 && Z.p10[i] === Z.p90[i], `tuổi ${r.age}`));
  // (lệch ≤ 5 đồng do exp/log dấu phẩy động.) Trung vị log-normal thấp hơn đường tất định (lợi suất trung bình cộng) — biến động làm giảm tăng trưởng gộp.
  assert.ok(A.p50[plan.years] < plan.rows[plan.years].balance);
  assert.equal(E.simulate({ ...q, volPct: null }), null); assert.equal(E.simulate({ ...q, meanPcts: null, volPct: 10 }), null, 'thiếu lợi suất kỳ vọng → không chạy');
});

/* ---------------- v1.40 — Hộp duyệt giao dịch & xem chung hộ gia đình ---------------- */
test('P8-T2 (engine): hộp duyệt — trùng trong lần dán, khớp kỳ định kỳ gần nhất, mỗi kỳ dùng một lần', () => {
  const I = [
    { date: '2026-12-05', amount: 6500000, type: 'expense', key: 'ck tien nha' },
    { date: '2026-12-05', amount: 6500000, type: 'expense', key: 'ck tien nha' },   // dán lại cùng tin
    { date: '2026-12-05', amount: 6500000, type: 'expense', key: '' },              // thông báo đẩy không có nội dung
    { date: '2026-12-05', amount: 45000, type: 'expense', key: 'cafe' },
    { date: '2026-12-05', amount: 45000, type: 'expense', key: 'gui xe' },          // cùng tiền, khác nội dung → không trùng
    { date: '2026-12-05', amount: 6500000, type: 'income', key: 'ck tien nha' },    // khác chiều
    null];
  assert.deepEqual(E.batchDupes(I), [-1, 0, 0, -1, -1, -1, -1]);
  const occ = [
    { ruleId: 'rent', date: '2026-12-05', amount: 6500000, type: 'expense', acct: 'a:bank' },
    { ruleId: 'net', date: '2026-12-10', amount: 220000, type: 'expense', acct: 'a:bank' },
    { ruleId: 'sal', date: '2026-12-05', amount: 25000000, type: 'income', acct: 'a:bank' },
    { ruleId: 'rent2', date: '2027-01-05', amount: 6500000, type: 'expense', acct: 'a:bank' }];
  const items = [
    { date: '2026-12-06', amount: 6500000, type: 'expense', acct: 'a:bank' },
    { date: '2026-12-03', amount: 6500000, type: 'expense', acct: 'a:bank' },   // cũng hợp, nhưng xa kỳ hơn → không lấy lại kỳ tháng 12
    { date: '2026-12-12', amount: 228000, type: 'expense', acct: 'a:bank' },    // lệch 3,6% ≤ 5%
    { date: '2026-12-05', amount: 25000000, type: 'income', acct: 'a:other' },  // khác tài khoản
    { date: '2026-12-25', amount: 220000, type: 'expense', acct: 'a:bank' },    // quá 10 ngày sau kỳ
    { date: '2026-12-29', amount: 6500000, type: 'expense', acct: 'a:bank' }];  // 7 ngày trước kỳ tháng 1 → khớp kỳ tháng 1
  assert.deepEqual(E.matchRecurring(items, occ), [{ occ: 0, days: 1, exact: true }, null, { occ: 1, days: 2, exact: false }, null, null, { occ: 3, days: -7, exact: true }]);
  assert.deepEqual(E.matchRecurring([{ date: '2026-12-10', amount: 240000, type: 'expense', acct: 'a:bank' }], occ), [null], 'lệch 9% > 5% → không khớp');
  assert.deepEqual(E.matchRecurring([{ date: '2026-12-10', amount: 240000, type: 'expense' }], occ, { tolPct: 10 }), [{ occ: 1, days: 0, exact: false }], 'tin không có tài khoản vẫn khớp được');
});

test('P8-T5 (engine): xem chung hộ gia đình — cộng tổng, tỷ lệ tính trên tổng, thiếu dòng tiền thì ghi rõ', () => {
  const a = { netWorth: 1e9, totalAssets: 1.5e9, liabilities: 5e8, liquid: 2e8, income: 40e6, spend: 20e6, debtService: 8e6, ok: true };
  const b = { netWorth: 3e8, totalAssets: 3e8, liabilities: 0, liquid: 1e8, income: 20e6, spend: 12e6, debtService: 0, ok: true };
  const S = E.householdSum([a, b]);
  assert.deepEqual(S, { members: 2, netWorth: 1.3e9, totalAssets: 1.8e9, liabilities: 5e8, liquid: 3e8, income: 60e6, spend: 32e6, debtService: 8e6, surplus: 20e6, flowComplete: true, savingsRatePct: 33.3, dtiPct: 13.3, runwayMonths: 9.4 });
  const T = E.householdSum([a, { ...b, ok: false }]);
  assert.equal(T.flowComplete, false); assert.equal(T.income, 40e6); assert.equal(T.netWorth, 1.3e9, 'tài sản vẫn cộng đủ');
  assert.equal(E.householdSum([]).savingsRatePct, null);
});
