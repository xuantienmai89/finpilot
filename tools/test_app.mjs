// Kiểm thử MỨC ỨNG DỤNG (Chromium qua Playwright): nạp fixture v9 vào app thật, so kết quả tính toán
// với snapshot đã ghi (characterization) và kiểm tra mọi trang hiển thị không lỗi.
// Chạy: node --test tools/            (tự bỏ qua nếu máy không có playwright)
// Ghi lại snapshot sau khi CỐ Ý đổi cách tính: UPDATE_SNAPSHOTS=1 node --test tools/test_app.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, TODAY, loadPlaywright, openApp } from './lib/app.mjs';

const FIXTURE = path.join(ROOT, 'tools/fixtures/demo_state_v9.json');
const SNAP = path.join(ROOT, 'tools/fixtures/snapshots/app_calc.json');
const UPDATE = process.env.UPDATE_SNAPSHOTS === '1';
const skip = loadPlaywright() ? false : 'không có playwright — bỏ qua kiểm thử mức app';
// CI đặt FINPILOT_REQUIRE_APP_TESTS=1: thiếu Playwright là LỖI, không được lặng lẽ bỏ qua rồi báo xanh.
if (skip && process.env.FINPILOT_REQUIRE_APP_TESTS) throw new Error('FINPILOT_REQUIRE_APP_TESTS=1 nhưng không tải được playwright — kiểm thử mức app sẽ bị bỏ qua.');

let app; const raw = JSON.parse(fs.readFileSync(FIXTURE, 'utf8'));

before(async () => { if (!skip) app = await openApp(); });
after(async () => { if (app) await app.close(); });

/** Biến thể dữ liệu để phủ các nhánh của Tháp dòng tiền / kế hoạch nợ (mô tả bằng tên, áp trong trình duyệt). */
const VARIANTS = ['base', 'tier1_short', 'card_no_rate', 'waterfall_off', 'high_threshold', 'no_data'];

test('fixture v9 hợp lệ theo Validation.integrity', { skip }, async () => {
  const r = await app.page.evaluate(raw => { const I = FinPilot._internal; const st = I.App.normalizeLoaded(raw); const x = I.Validation.integrity(st); return { errors: x.errors, warnings: x.warnings || [] }; }, raw);
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.warnings, []);
});

test('P0-T2: chuẩn hóa idempotent — normalize(normalize(x)) ≡ normalize(x)', { skip }, async () => {
  const r = await app.page.evaluate(raw => {
    const I = FinPilot._internal; const a = I.App.normalizeLoaded(raw); const b = I.App.normalizeLoaded(JSON.parse(JSON.stringify(a)));
    return { a: JSON.stringify(a), b: JSON.stringify(b), schema: a.meta.schemaVersion };
  }, raw);
  assert.equal(r.b, r.a);
  assert.ok(Number.isInteger(r.schema) && r.schema >= 9);
});

test('P0-T1: kết quả tính toán khớp snapshot (characterization)', { skip }, async () => {
  const got = await app.page.evaluate(({ raw, today, variants }) => {
    const I = FinPilot._internal;
    const clean = v => JSON.parse(JSON.stringify(v, (k, x) => {
      if (typeof x === 'function') return undefined;
      if (x instanceof Map) return Object.fromEntries(x);
      if (x instanceof Set) return Array.from(x).sort();
      if (typeof x === 'number' && !Number.isInteger(x)) return Number.isFinite(x) ? Math.round(x * 1e6) / 1e6 : String(x);
      return x;
    }));
    const mutate = (st, v) => {
      if (v === 'tier1_short') st.settings.waterfall.minEmergencyMonths = 12;
      if (v === 'card_no_rate') { st.debts.find(d => d.id === 'debt_card').interestRate = null; st.goals = []; }
      if (v === 'waterfall_off') st.settings.waterfall.enabled = false;
      if (v === 'high_threshold') st.settings.waterfall.highInterestThreshold = 40;
      if (v === 'no_data') { st.transactions = []; st.recurring = []; st.holdings = []; }
      return st;
    };
    const out = {};
    for (const v of variants) {
      const st = mutate(I.App.normalizeLoaded(JSON.parse(JSON.stringify(raw))), v);
      out[v] = clean({
        waterfall: I.CapitalWaterfall.compute(st, today),
        debtPlan: I.DebtPlan.compute(st, today),
        avgExpense: I.Insights.avgMonthlyExpense(st),
        current: (({ liquid, cash, totalAssets, liabilities, netWorth }) => ({ liquid, cash, totalAssets, liabilities, netWorth }))(I.Ledger.current(st)),
        health: I.Health.build(st, I.App.prefs),
        advisor: { rate: I.Advisor.rate(st), fv: I.Advisor.fv(1000000, 8, 10), habitFood: I.Advisor.habit(st, 'cat_exp_food', today), habitCafe: I.Advisor.habit(st, 'cat_exp_cafe', today) }
      });
    }
    return out;
  }, { raw, today: TODAY, variants: VARIANTS });
  if (UPDATE || !fs.existsSync(SNAP)) {
    fs.mkdirSync(path.dirname(SNAP), { recursive: true });
    fs.writeFileSync(SNAP, JSON.stringify(got, null, 1) + '\n');
    if (!UPDATE) assert.fail('Chưa có snapshot — đã ghi mới. Chạy lại để kiểm tra.');
    return;
  }
  const want = JSON.parse(fs.readFileSync(SNAP, 'utf8'));
  for (const v of VARIANTS) assert.deepEqual(got[v], want[v], `Biến thể "${v}" lệch snapshot`);
});

test('mọi trang hiển thị không lỗi với fixture', { skip }, async () => {
  const routes = ['dashboard', 'advisor', 'transactions', 'budgets', 'reports', 'assets', 'accounts', 'savings', 'goals', 'recurring', 'portfolio', 'layers', 'journal', 'discipline', 'health', 'data', 'settings'];
  await app.page.evaluate(raw => { const I = FinPilot._internal; I.App.state = I.App.normalizeLoaded(raw); }, raw);
  const bad = [];
  for (const r of routes) {
    await app.page.evaluate(r => { location.hash = '#/' + r; }, r);
    await app.page.waitForFunction(r => FinPilot._internal.App.route === r, r, { timeout: 5000 });
    await app.page.waitForTimeout(120);
    const txt = await app.page.locator('#view').innerText();
    if (/Đã xảy ra lỗi khi hiển thị trang/.test(txt) || /NaN|Infinity|undefined/.test(txt)) bad.push(r + ': ' + (txt.match(/.{0,60}(Đã xảy ra lỗi|NaN|Infinity|undefined).{0,60}/s) || [''])[0].replace(/\s+/g, ' '));
  }
  assert.deepEqual(bad, []);
  assert.deepEqual(app.errors, []);
});

/* ======================= v1.33 — Phase 1 ======================= */
test('P1-T6b: thẻ trả đủ mỗi tháng không khóa DCA — 4,5tr chi trong kỳ vào dự phòng trả thẻ', { skip }, async () => {
  const r = await app.page.evaluate(({ raw, today }) => {
    const I = FinPilot._internal; const st = I.App.normalizeLoaded(raw); const W = I.CapitalWaterfall.compute(st, today);
    return { t2: W.t2.debts.map(x => x.d.id), cr: W.cardReserve.total, reason: W.cardReserve.items[0].reason, t1: W.t1.status, t3: W.t3.status, safe: W.t3.safeDcaAmount, raw: W.rawAvailable, avail: W.availableCash };
  }, { raw, today: TODAY });
  assert.deepEqual(r.t2, []);
  assert.equal(r.cr, 4500000); assert.equal(r.reason, 'held');
  assert.equal(r.avail, r.raw - 4500000);
  assert.equal(r.t1, 'passed'); assert.equal(r.t3, 'unlocked'); assert.equal(r.safe, 8000000);
});

test('P1: thẻ có sao kê quá hạn chưa trả → phần quá hạn vào Tầng 2, không giữ trùng', { skip }, async () => {
  const r = await app.page.evaluate(({ raw, today }) => {
    const I = FinPilot._internal; const st = I.App.normalizeLoaded(raw);
    // Bỏ khoản trả thẻ ngày 10/12 → sao kê 25/11 quá hạn 9 ngày chưa trả.
    st.transactions = st.transactions.filter(t => !(t.type === 'debt_payment' && t.debtId === 'debt_card' && t.date === '2026-12-10'));
    const ov = I.CardCycle.overdue(st, st.debts.find(d => d.id === 'debt_card'), today);
    const W = I.CapitalWaterfall.compute(st, today);
    return { ov, t2: W.t2.debts.map(x => [x.d.id, x.bal]), cr: W.cardReserve.total, bal: W.cardReserve.items[0].balance };
  }, { raw, today: TODAY });
  assert.ok(r.ov > 0);
  assert.deepEqual(r.t2, [['debt_card', r.ov]]);
  assert.equal(r.cr, r.bal - r.ov); // chỉ phần chưa đến hạn được giữ thêm
});

test('P1: migration v9 → v10 mềm, idempotent; trường mới giữ được qua chuẩn hóa', { skip }, async () => {
  const r = await app.page.evaluate(raw => {
    const I = FinPilot._internal; const M = I.Model;
    const a = I.App.normalizeLoaded(raw);
    const card = M.debt({ ...a.debts.find(d => d.id === 'debt_card'), minPaymentPct: 5, includeInCardReserve: false, contractualPayment: 999 });
    const bad = M.debt({ ...a.debts.find(d => d.id === 'debt_card'), minPaymentPct: -3, includeInCardReserve: true });
    const loan = M.debt({ ...a.debts.find(d => d.id === 'debt_home'), contractualPayment: 12700000, minPaymentPct: 5 });
    const pay = M.transaction({ ...a.transactions.find(t => t.type === 'debt_payment'), prepay: true });
    const exp = M.transaction({ ...a.transactions.find(t => t.type === 'expense'), prepay: true });
    const st2 = JSON.parse(JSON.stringify(a)); st2.debts = st2.debts.map(d => d.id === 'debt_card' ? card : d); st2.transactions = st2.transactions.map(t => t.id === pay.id ? pay : t);
    st2.settings.ips = { signedAt: '2026-12-01T00:00:00.000Z', emergencyBasis: 'total', maxDtiPct: 35, minDscr: 1.5, inflationPct: 4.5, junk: 1 };
    const b = I.App.normalizeLoaded(st2); const c = I.App.normalizeLoaded(JSON.parse(JSON.stringify(b)));
    return { schema: a.meta.schemaVersion, ips: a.settings.ips, card, bad, loan, pay: pay.prepay, exp: 'prepay' in exp, ips2: b.settings.ips, idem: JSON.stringify(b) === JSON.stringify(c), errs: I.Validation.integrity(b).errors };
  }, raw);
  assert.ok(r.schema >= 10);
  const P2 = { benchmarkSavingsRate: 5.5, benchmarkTargetReturn: null, maxSingleStockPct: null, maxSingleSectorPct: null, maxSingleStockPctNW: null, prepayRiskPremiumPct: null, dependents: 0, coverageYears: 5, maxPremiumToIncomePct: null, swrPct: 4, returnVolPct: null }; // trường v11–v12, mặc định
  assert.deepEqual(r.ips, { signedAt: null, emergencyBasis: 'survival', maxDtiPct: null, minDscr: null, inflationPct: 4, ...P2 });
  assert.equal(r.card.minPaymentPct, 5); assert.equal(r.card.includeInCardReserve, false); assert.equal('contractualPayment' in r.card, false);
  assert.equal('minPaymentPct' in r.bad, false); assert.equal('includeInCardReserve' in r.bad, false);
  assert.equal(r.loan.contractualPayment, 12700000); assert.equal('minPaymentPct' in r.loan, false);
  assert.equal(r.pay, true); assert.equal(r.exp, false);
  assert.deepEqual(r.ips2, { signedAt: '2026-12-01T00:00:00.000Z', emergencyBasis: 'total', maxDtiPct: 35, minDscr: 1.5, inflationPct: 4.5, ...P2 });
  assert.equal(r.idem, true); assert.deepEqual(r.errs, []);
});

test('P1: dòng tiền trên fixture — runway, DTI theo PMT, động cơ tài sản ròng khớp, dự báo 90 ngày', { skip }, async () => {
  const r = await app.page.evaluate(({ raw, today }) => {
    const I = FinPilot._internal; const st = I.App.normalizeLoaded(raw);
    const B = I.FinInputs.burn(st, today); const F = I.FinInputs.forecast(st, today); const N = I.FinInputs.nwMonths(st, 6, today);
    // Trả trước hạn 200tr trong tháng 11 không làm đổi nghĩa vụ (P1-T9 trên dữ liệu thật).
    const st2 = JSON.parse(JSON.stringify(st)); st2.transactions.push(I.Model.transaction({ id: 'txn_prepay', type: 'debt_payment', date: '2026-11-20', amount: 200000000, principal: 200000000, interest: 0, accountId: 'acc_sav', debtId: 'debt_home', prepay: true, createdAt: '2026-11-20T00:00:00.000Z', updatedAt: '' }));
    const B2 = I.FinInputs.burn(I.App.normalizeLoaded(st2), today);
    return { surv: B.survivalRunwayMonths, liv: B.livingRunwayMonths, sink: B.sinkingMonthly, ds: B.ds.items, dti: B.ratios.dtiPct, dscr: B.ratios.dscr,
      nw: N.map(x => [x.month, x.unexplained]), nwDec: N[N.length - 1], fc: { n: F.days.length, first: F.days[0].date, neg: F.negativeFrom, hasDoc: F.events.some(e => e.kind === 'doc' && e.date === '2027-01-08'), hasCard: F.events.some(e => e.kind === 'card' && e.amount === -4500000) },
      ds2: B2.ds.items.find(x => x.debtId === 'debt_home') };
  }, { raw, today: TODAY });
  assert.equal(r.sink, 2333333); // bảo hiểm nhân thọ 28tr / 12 tháng
  assert.deepEqual(r.ds.map(x => x.source), ['pmt', 'unknown']);
  assert.ok(r.surv > 0 && r.liv > 0 && r.dti > 0 && r.dscr > 0);
  for (const [k, u] of r.nw) assert.equal(u, 0, `tháng ${k}: dữ liệu fixture đầy đủ nên phần chưa giải thích phải = 0`);
  assert.equal(r.nwDec.market, 15500000); // vàng +6tr, FPT +6tr, MBB +3,5tr
  assert.equal(r.fc.n, 90); assert.equal(r.fc.first, TODAY); assert.equal(r.fc.neg, null); assert.ok(r.fc.hasDoc); assert.ok(r.fc.hasCard);
  assert.equal(r.ds2.source, 'pmt'); // vẫn theo hợp đồng; dư nợ thấp hơn sau trả trước → PMT thấp hơn, không cộng 200tr vào nghĩa vụ
  assert.ok(r.ds2.amount < r.ds[0].amount);
});

/* ----------------------------- Phase 2 (v1.34) ----------------------------- */
test('P2: migration v10 → v11 mềm — ngưỡng danh mục mặc định null, giá trị hợp lệ giữ được, sai bị bỏ', { skip }, async () => {
  const r = await app.page.evaluate(raw => {
    const I = FinPilot._internal; const a = I.App.normalizeLoaded(raw);
    const v10 = JSON.parse(JSON.stringify(a)); v10.meta.schemaVersion = 10; v10.settings.ips = { signedAt: '2026-12-01T00:00:00.000Z', emergencyBasis: 'survival', maxDtiPct: 35, minDscr: null, inflationPct: 4 };
    const b = I.App.normalizeLoaded(v10);
    const v11 = JSON.parse(JSON.stringify(b)); Object.assign(v11.settings.ips, { benchmarkSavingsRate: 6.1, benchmarkTargetReturn: 12, maxSingleStockPct: 25, maxSingleSectorPct: 40, maxSingleStockPctNW: 15 });
    const c = I.App.normalizeLoaded(v11); const d = I.App.normalizeLoaded(JSON.parse(JSON.stringify(c)));
    const bad = I.Model.ips({ benchmarkSavingsRate: -1, benchmarkTargetReturn: 0, maxSingleStockPct: 150, maxSingleSectorPct: '40', maxSingleStockPctNW: 0 });
    return { schema: b.meta.schemaVersion, b: b.settings.ips, c: c.settings.ips, idem: JSON.stringify(c) === JSON.stringify(d), bad, errs: I.Validation.integrity(c).errors };
  }, raw);
  assert.ok(r.schema >= 11);
  assert.deepEqual(r.b, { signedAt: '2026-12-01T00:00:00.000Z', emergencyBasis: 'survival', maxDtiPct: 35, minDscr: null, inflationPct: 4, benchmarkSavingsRate: 5.5, benchmarkTargetReturn: null, maxSingleStockPct: null, maxSingleSectorPct: null, maxSingleStockPctNW: null, prepayRiskPremiumPct: null, dependents: 0, coverageYears: 5, maxPremiumToIncomePct: null, swrPct: 4, returnVolPct: null });
  assert.deepEqual([r.c.benchmarkSavingsRate, r.c.benchmarkTargetReturn, r.c.maxSingleStockPct, r.c.maxSingleSectorPct, r.c.maxSingleStockPctNW], [6.1, 12, 25, 40, 15]);
  assert.deepEqual([r.bad.benchmarkSavingsRate, r.bad.benchmarkTargetReturn, r.bad.maxSingleStockPct, r.bad.maxSingleSectorPct, r.bad.maxSingleStockPctNW], [5.5, null, null, null, null]);
  assert.equal(r.idem, true); assert.deepEqual(r.errs, []);
});

test('P2: danh mục trên fixture — dòng tiền, lợi nhuận kỳ (< 1 năm), đối chứng tiết kiệm, tổng lợi nhuận', { skip }, async () => {
  const r = await app.page.evaluate(({ raw, today }) => {
    const I = FinPilot._internal; const st = I.App.normalizeLoaded(raw); const F = I.FinInputs;
    const P = F.portfolioPerf(st, 'all', today), A = F.portfolioCashflows(st, 'acc_inv', today), S = F.portfolioPerf(st, 'FPT', today);
    // biến thể: rút 5tr về ngân hàng + 1 mã dán tay không có sổ lệnh
    const st2 = JSON.parse(JSON.stringify(st));
    st2.transactions.push(I.Model.transaction({ id: 'txn_wd', type: 'transfer', date: '2026-12-15', amount: 5000000, accountId: 'acc_inv', toAccountId: 'acc_bank', createdAt: '2026-12-15T03:00:00.000Z', updatedAt: '2026-12-15T03:00:00.000Z' }));
    st2.holdings.push(I.Model.holding({ id: 'hld_acc_inv_HPG', accountId: 'acc_inv', symbol: 'HPG', qty: 100, avgCost: 20000, manualPrice: 26000, manualPriceAt: '2026-12-19T03:00:00.000Z', createdAt: '2026-10-01T03:00:00.000Z', updatedAt: '2026-10-01T03:00:00.000Z' }));
    const st2n = I.App.normalizeLoaded(st2); const P2 = F.portfolioCashflows(st2n, 'all', today);
    return { flows: P.cf.flows.map(f => [f.d, f.amount, f.kind]), terminal: P.cf.terminal.amount, cash: P.cf.cash, xirr: P.xirr, vs: P.vsSavings, target: P.vsTarget, total: P.total,
      accSame: JSON.stringify(A.all) === JSON.stringify(P.cf.all), fpt: S.cf.all.map(f => [f.d, f.amount]), fptPeriod: S.xirr.periodReturnPct,
      extra: P2.flows.filter(f => f.kind === 'withdraw' || f.kind === 'baseline').map(f => [f.d, f.amount, f.kind]), term2: P2.terminal.amount };
  }, { raw, today: TODAY });
  assert.deepEqual(r.flows[0], ['2026-06-01', -10000000, 'opening']);
  assert.equal(r.flows.length, 8); assert.ok(r.flows.slice(1).every(f => f[1] === -8000000 && f[2] === 'deposit'));
  assert.equal(r.terminal, 76100000); assert.equal(r.cash, 10100000); // 10 + 7×8 − 34,5 − 22 + cổ tức 0,6
  assert.equal(r.xirr.status, 'under_1y'); assert.equal(r.xirr.xirrPct, null); assert.equal(r.xirr.holdingDays, 201); assert.equal(r.xirr.periodReturnPct, 15.3);
  assert.equal(r.vs.contributed, 66000000); assert.equal(r.vs.actual, 76100000); assert.ok(r.vs.fv > 66000000 && r.vs.fv < 68000000, String(r.vs.fv)); assert.equal(r.target, null);
  assert.deepEqual([r.total.unrealized, r.total.dividends, r.total.realized, r.total.total], [9500000, 600000, 0, 10100000]);
  assert.equal(r.accSame, true);
  assert.deepEqual(r.fpt, [['2026-07-08', -34500000], ['2026-08-20', 600000], ['2026-12-19', 40500000]]); assert.equal(r.fptPeriod, 19.13);
  assert.deepEqual(r.extra, [['2026-10-01', -2000000, 'baseline'], ['2026-12-15', 5000000, 'withdraw']]);
  assert.equal(r.term2, 76100000 - 5000000 + 2600000);
});

test('P2: gợi ý ngành, tập trung theo ngưỡng IPS, gợi ý rót tiền khớp tuyệt đối', { skip }, async () => {
  const r = await app.page.evaluate(({ raw, today }) => {
    const I = FinPilot._internal; const st = I.App.normalizeLoaded(raw); const F = I.FinInputs;
    const hints = I.Sectors.hintsFor(st); const before = F.concentration(st, today);
    const st2 = JSON.parse(JSON.stringify(st));
    st2.sectors.push(I.Model.sector({ id: 'sec_ngan_hang', name: 'Ngân hàng', source: 'Gợi ý', createdAt: '2026-12-19T03:00:00.000Z', updatedAt: '2026-12-19T03:00:00.000Z' }));
    st2.holdings = st2.holdings.map(x => x.symbol === 'MBB' ? { ...x, sector: 'sec_ngan_hang' } : x);
    st2.settings.ips = { ...st2.settings.ips, maxSingleStockPct: 25, maxSingleSectorPct: 30, maxSingleStockPctNW: null };
    const unsigned = F.concentration(I.App.normalizeLoaded(JSON.parse(JSON.stringify(st2))), today);
    st2.settings.ips.signedAt = '2026-12-19T03:00:00.000Z';
    const s2 = I.App.normalizeLoaded(st2); const signed = F.concentration(s2, today);
    const reb = [1, 8000000, 12345679].map(c => F.rebalance(st, c).allocated);
    return { hints, before: { active: before.active, alerts: before.alerts }, unsigned: unsigned.alerts.length, signed: signed.alerts.map(a => [a.kind, a.symbol || a.sector, a.pct]), stubDue: I.Sectors.due(s2.sectors, today).length, reb };
  }, { raw, today: TODAY });
  assert.deepEqual(r.hints, [{ symbol: 'FPT', name: 'Công nghệ' }, { symbol: 'MBB', name: 'Ngân hàng' }]);
  assert.deepEqual(r.before, { active: false, alerts: [] });
  assert.equal(r.unsigned, 0, 'chưa ký IPS → không cảnh báo');
  assert.deepEqual(r.signed, [['stock', 'FPT', 61.36], ['stock', 'MBB', 38.64], ['sector', 'Ngân hàng', 38.64]]);
  assert.equal(r.stubDue, 0, 'hồ sơ ngành khung (từ gợi ý) không bị coi là đến hạn xem lại');
  assert.deepEqual(r.reb, [1, 8000000, 12345679]);
});

/* ----------------------------- Phase 3 (v1.35) ----------------------------- */
test('P3: migration v11 → v12 mềm — trường lãi ưu đãi / phí phạt / mục đích giữ được, sai bị bỏ, thẻ bỏ qua ưu đãi', { skip }, async () => {
  const r = await app.page.evaluate(raw => {
    const I = FinPilot._internal; const a = I.App.normalizeLoaded(raw);
    const v11 = JSON.parse(JSON.stringify(a)); v11.meta.schemaVersion = 11; delete v11.settings.ips.prepayRiskPremiumPct;
    const home = v11.debts.find(d => d.id === 'debt_home'); const card = v11.debts.find(d => d.id === 'debt_card');
    Object.assign(home, { rateType: 'promo_then_floating', promoRate: 7.5, promoEndDate: '2027-01-31', refRate: 6.5, margin: 3.5, purpose: 'productive',
      prepayPenaltySteps: [{ untilDate: '2028-06-30', pct: 1 }, { untilDate: '2027-06-30', pct: 2 }, { untilDate: '2027-06-30', pct: 3 }, { untilDate: 'xx', pct: 1 }, { untilDate: '2029-01-01', pct: 50 }] });
    Object.assign(card, { rateType: 'promo_then_floating', promoRate: 0, promoEndDate: '2027-01-31', refRate: 5, purpose: 'consumptive' });
    v11.settings.ips.prepayRiskPremiumPct = 1.55;
    const b = I.App.normalizeLoaded(v11); const c = I.App.normalizeLoaded(JSON.parse(JSON.stringify(b)));
    const h = b.debts.find(d => d.id === 'debt_home'), k = b.debts.find(d => d.id === 'debt_card');
    const bad = I.Model.debt({ ...h, rateType: 'weird', refRate: 80, margin: -20, purpose: 'x' });
    return { schema: b.meta.schemaVersion, prem: b.settings.ips.prepayRiskPremiumPct, h: [h.rateType, h.promoRate, h.promoEndDate, h.refRate, h.margin, h.purpose, h.prepayPenaltySteps],
      k: [k.rateType, 'promoRate' in k, 'refRate' in k, 'purpose' in k], bad: [bad.rateType, 'refRate' in bad, 'margin' in bad, 'purpose' in bad],
      idem: JSON.stringify(b) === JSON.stringify(c), errs: I.Validation.integrity(b).errors };
  }, raw);
  assert.ok(r.schema >= 12); assert.equal(r.prem, 1.6);
  assert.deepEqual(r.h, ['promo_then_floating', 7.5, '2027-01-31', 6.5, 3.5, 'productive', [{ untilDate: '2027-06-30', pct: 2 }, { untilDate: '2028-06-30', pct: 1 }]]);
  assert.deepEqual(r.k, ['', false, false, false], 'thẻ tín dụng không có lãi ưu đãi / mục đích vay');
  assert.deepEqual(r.bad, ['', false, false, false]);
  assert.equal(r.idem, true); assert.deepEqual(r.errs, []);
});

test('P3: fixture — tái định giá, sức chịu đựng, mua lớn, trả trước; UI hiện huy hiệu và tab không lỗi', { skip }, async () => {
  const r = await app.page.evaluate(({ raw, today }) => {
    const I = FinPilot._internal; const F = I.FinInputs; const st0 = I.App.normalizeLoaded(raw);
    const S0 = F.stress(st0, {}, today);
    const st = JSON.parse(JSON.stringify(st0)); st.settings.ips = { ...st.settings.ips, signedAt: '2026-12-19T03:00:00.000Z', maxDtiPct: 35, benchmarkTargetReturn: 12, prepayRiskPremiumPct: 1.5 };
    Object.assign(st.debts.find(d => d.id === 'debt_home'), { rateType: 'promo_then_floating', promoRate: 7.5, promoEndDate: '2027-01-31', refRate: 6.5, margin: 3.5, prepayPenaltySteps: [{ untilDate: '2027-06-30', pct: 2 }, { untilDate: '2028-06-30', pct: 1 }] });
    const s = I.App.normalizeLoaded(st);
    const reset = F.rateResets(s, today).items; const S = F.stress(s, { bumpPct: 2 }, today);
    const buy = F.bigPurchase(s, { price: 100000000, mode: 'cash' }, today); const pp = F.prepay(s, 'debt_home', 200000000, 'keepPayment', today);
    const next = I.Health.build(s).next[0]; const cal = I.FinCal.events(s, today, '2028-12-31', today).filter(e => e.kind === 'reset' || e.kind === 'penalty').map(e => [e.kind, e.date]);
    I.App.state = s;
    return { inc: S0.income.survivalMonths, loss0: S0.market.loss, reset: reset.map(x => [x.date, x.daysUntil, x.fromRate, x.toRate, x.oldPayment, x.newPayment, x.delta]),
      rate: [S.rate.debtService, S.rate.newDebtService, S.rate.items.length], comb: S.combined.extraDebtService,
      buy: [buy.flags.map(f => f.id), buy.basis.expectedReturnPct], pp: [pp.penaltyPct, pp.penalty, pp.monthsNew, pp.hurdlePct, pp.favorsPrepay, pp.nextPenaltyDrop],
      next: [next.tone, next.route], cal };
  }, { raw, today: TODAY });
  assert.equal(r.inc, 7.9); assert.equal(r.loss0, 323100000);
  assert.deepEqual(r.reset, [['2027-02-01', 44, 7.5, 10, 12659527, 14317594, 1658067]]);
  assert.equal(r.rate[0], 12659527); assert.ok(r.rate[1] > 14317594, 'lãi +2 sau tái định giá phải cao hơn mức trả sau ưu đãi'); assert.equal(r.rate[2], 1);
  assert.equal(r.comb, r.rate[1] - r.rate[0]);
  assert.deepEqual(r.buy, [['breaches_emergency', 'pauses_dca_over_3m'], 12]);
  assert.deepEqual(r.pp.slice(0, 5), [2, 4000000, 105, 10.5, false]); assert.deepEqual(r.pp[5], { date: '2027-07-01', pct: 1 });
  assert.deepEqual(r.next, ['amber', 'assets']);
  assert.deepEqual(r.cal, [['reset', '2027-02-01'], ['penalty', '2027-07-01'], ['penalty', '2028-07-01']]);
  // UI: huy hiệu ở bảng nợ, modal trả trước, hai tab mới của Trợ lý.
  const p = app.page; const errs0 = app.errors.length;
  await p.evaluate(() => { location.hash = '#/assets'; FinPilot._internal.App.render(); }); await p.waitForTimeout(300);
  assert.match(await p.locator('.reset-badge').first().innerText(), /44 ngày nữa hết ưu đãi/);
  await p.click('button[title="Trả trước hay đầu tư?"]'); await p.fill('input[name=ppAmount]', '200000000'); await p.waitForTimeout(400);
  assert.match(await p.locator('.pp-out').innerText(), /thấp hơn ngưỡng đầu tư 10,5%/);
  await p.click('.modal button:has-text("Đóng")');
  for (const tab of ['stress', 'buy', 'overview']) { await p.evaluate(t => { const I = FinPilot._internal; I.App.setPref('advTab', t); location.hash = '#/advisor'; I.App.render(); }, tab); await p.waitForTimeout(300); }
  assert.deepEqual(app.errors.slice(errs0), []);
});

/* ======================= Phase 4 (v1.36, schema v13) — Cố vấn toàn diện ======================= */
test('P4: migration v12 → v13 mềm — IPS bảo vệ/FI, quy tắc thuế, trạng thái hàng đợi, trường bảo hiểm của giấy tờ', { skip }, async () => {
  const r = await app.page.evaluate(raw => {
    const I = FinPilot._internal; const a = I.App.normalizeLoaded(raw);
    const v12 = JSON.parse(JSON.stringify(a)); v12.meta.schemaVersion = 12;
    for (const k of ['dependents', 'coverageYears', 'maxPremiumToIncomePct', 'swrPct']) delete v12.settings.ips[k];
    delete v12.settings.taxRules; delete v12.settings.advisorState;
    v12.settings.docs = [{ id: 'd1', name: 'BH nhân thọ', kind: 'life_ins', due: '2027-01-08', repeat: 12, amount: 28000000, note: '', coverage: 1500000000, policyKind: 'term', insured: 'Bố' },
      { id: 'd2', name: 'Đăng kiểm', kind: 'inspection', due: '2027-03-01', repeat: 12, amount: null, note: '', coverage: 5, policyKind: 'term', insured: 'X' },
      { id: 'd3', name: 'BH xe', kind: 'vehicle_ins', due: '2027-03-01', repeat: 12, amount: 500000, note: '', coverage: -1, policyKind: 'weird' }];
    const b = I.App.normalizeLoaded(v12); const c = I.App.normalizeLoaded(JSON.parse(JSON.stringify(b)));
    const v13 = JSON.parse(JSON.stringify(b));
    Object.assign(v13.settings.ips, { dependents: 3.5, coverageYears: 99, maxPremiumToIncomePct: 12.34, swrPct: 3.55 });
    v13.settings.taxRules = [{ id: 'bad', effectiveFrom: '2027-01-01' }, { ...b.settings.taxRules[1], id: 'vn_2027', effectiveFrom: '2027-07-01', brackets: [{ upTo: 10000000, ratePct: 5 }, { upTo: null, ratePct: 20 }] }];
    v13.settings.advisorState = { done: { life_gap: '2026-12-01', bad: 'x' }, snoozed: { y: '2026-13-40' } };
    const d = I.App.normalizeLoaded(v13);
    return { schema: b.meta.schemaVersion, ips: ['dependents', 'coverageYears', 'maxPremiumToIncomePct', 'swrPct'].map(k => b.settings.ips[k]), tax: b.settings.taxRules.map(x => x.id), adv: b.settings.advisorState,
      docs: b.settings.docs.map(x => [x.id, x.coverage ?? null, x.policyKind ?? null, x.insured ?? null]), idem: JSON.stringify(b) === JSON.stringify(c), errs: I.Validation.integrity(b).errors,
      ips2: ['dependents', 'coverageYears', 'maxPremiumToIncomePct', 'swrPct'].map(k => d.settings.ips[k]), tax2: d.settings.taxRules.map(x => x.id), adv2: d.settings.advisorState };
  }, raw);
  assert.ok(r.schema >= 13);
  assert.deepEqual(r.ips, [0, 5, null, 4]);
  assert.deepEqual(r.tax, ['vn_2020', 'vn_2026']);
  assert.deepEqual(r.adv, { done: {}, snoozed: {}, outcomes: [] });
  assert.deepEqual(r.docs, [['d1', 1500000000, 'term', 'Bố'], ['d2', null, null, null], ['d3', null, null, null]], 'trường bảo hiểm chỉ giữ ở loại bảo hiểm và khi hợp lệ');
  assert.equal(r.idem, true); assert.deepEqual(r.errs, []);
  assert.deepEqual(r.ips2[1], 5, 'số năm bảo vệ ngoài 1–30 bị bỏ'); assert.equal(r.ips2[0], 0, 'người phụ thuộc phải là số nguyên');
  assert.equal(r.ips2[2], 12.3); assert.equal(r.ips2[3], 3.6);
  assert.deepEqual(r.tax2, ['vn_2027'], 'bộ quy tắc sai bị bỏ, bộ hợp lệ giữ');
  assert.deepEqual(r.adv2, { done: { life_gap: '2026-12-01' }, snoozed: {}, outcomes: [] });
});

test('P4: fixture — Lá chắn bảo vệ, tự do tài chính, thuế TNCN, hàng đợi cố vấn; UI tab Việc cần làm / Họp CFO / Thuế', { skip }, async () => {
  const r = await app.page.evaluate(({ raw, today }) => {
    const I = FinPilot._internal; const F = I.FinInputs; const st = I.App.normalizeLoaded(raw);
    st.settings.ips = { ...st.settings.ips, dependents: 2 };
    const P = F.protection(st, today); const FI = F.fi(st, today);
    const T = F.pit(st, { monthlyGross: 55000000 }); const Y = F.pitYear(st, { monthlyGross: 55000000, year: '2026' });
    const A = I.Health.build(st).advice;
    const st2 = JSON.parse(JSON.stringify(st)); st2.settings.advisorState = { done: { [A.top[0].id]: today }, snoozed: { [A.top[1].id]: '2027-01-18' } };
    const A2 = I.Health.build(I.App.normalizeLoaded(st2)).advice;
    return { P: [P.need, P.have, P.lifeGap, P.premiumToIncomePct, P.untyped, P.healthCovered], FI: [FI.target, FI.yearsToFI, FI.status, FI.returnSource],
      T: [T.ruleSetId, T.bhxhBhyt, T.deduction, T.monthlyTax, T.net, T.levers.map(l => [l.id, l.monthly])], Y: [Y.rules, Y.months.length, Y.tax === Y.months.reduce((s, m) => s + m.monthlyTax, 0)],
      top: A.top.map(x => x.id), every: A.items.every(x => x.evidence.length > 0 && x.action && x.action.route), unsigned: A.items.filter(x => /^(dti|dscr|premium|conc)/.test(x.id)).length,
      top2: A2.top.map(x => x.id), done2: A2.done.map(x => x.id), sn2: A2.snoozed.map(x => x.id) };
  }, { raw, today: TODAY });
  assert.deepEqual(r.P, [2329036372, 335003311, 1994033061, 4.2, 1, false]);
  assert.deepEqual(r.FI, [8679999900, 27.6, 'on_track', 'assumed']); // v1.37: cùng mô hình với nghỉ hưu — lợi suất thực Fisher (1,08/1,04−1), bước năm, để dành gửi cuối năm (v1.36: 26,3)
  assert.deepEqual(r.T, ['vn_2026', 4807000, 27900000, 1674300, 47968700, [['dependent', 620000], ['pension', 100000]]]);
  assert.deepEqual(r.Y, [['vn_2026'], 12, true]);
  assert.deepEqual(r.top, ['high_rate:debt_card', 'life_gap', 'layer:t_reserve']);
  assert.equal(r.every, true, 'mỗi việc có bằng chứng và đường dẫn');
  assert.equal(r.unsigned, 0, 'chưa ký IPS thì không có việc dựa trên ngưỡng DTI/DSCR/phí bảo hiểm/tập trung');
  assert.ok(!r.top2.includes(r.top[0]) && !r.top2.includes(r.top[1]), 'việc đã làm / tạm ẩn rời khỏi top');
  assert.deepEqual([r.done2, r.sn2], [[r.top[0]], [r.top[1]]]);
  // UI
  const p = app.page; const errs0 = app.errors.length;
  await p.evaluate(raw => { const I = FinPilot._internal; const st = I.App.normalizeLoaded(raw); st.settings.ips = { ...st.settings.ips, dependents: 2 }; I.App.state = I.App.normalizeLoaded(st); I.App.setPref('advTab', 'todo'); location.hash = '#/advisor'; I.App.render(); }, raw);
  await p.waitForTimeout(300);
  assert.equal(await p.locator('.adv-top .adv-item').count(), 3);
  await p.click('.adv-top .adv-item:first-child button:has-text("Đã làm")'); await p.waitForTimeout(400);
  assert.deepEqual(await p.evaluate(() => Object.keys(FinPilot._internal.App.state.settings.advisorState.done)), ['high_rate:debt_card']);
  await p.evaluate(() => { const I = FinPilot._internal; I.App.setPref('advTab', 'cfo'); I.App.render(); }); await p.waitForTimeout(300);
  await p.click('text=Chốt 3 việc & ghi vào nhật ký'); await p.waitForTimeout(400);
  const dec = await p.evaluate(() => { const d = FinPilot._internal.App.state.decisions.at(-1); return [d.kind, d.fromRef, d.reviewDate, d.checks.length]; });
  assert.deepEqual(dec, ['other', 'cfo:2026-12', '2027-01-01', 3]);
  for (const r2 of ['health', 'dashboard', 'settings']) { await p.evaluate(h => { location.hash = '#/' + h; FinPilot._internal.App.render(); }, r2); await p.waitForTimeout(250); }
  await p.fill('input[name=tax_gross]', '55000000'); await p.waitForTimeout(300);
  assert.match(await p.locator('[aria-live=polite]').filter({ hasText: 'Thuế TNCN/tháng' }).first().innerText(), /1\.674\.300/);
  assert.deepEqual(app.errors.slice(errs0), []);
});

test('P4-T3: Gói cho Claude — IPS ở đầu, không số tiền khi tắt, tên thay bằng nhãn loại, chữ tự viết được lọc, không bao giờ xuất người được bảo hiểm', { skip }, async () => {
  const r = await app.page.evaluate(raw => {
    const I = FinPilot._internal; const st = I.App.normalizeLoaded(raw);
    st.settings.principles = [{ id: 'p1', text: 'Không vay quá 500 triệu, gọi 0912345678 trước khi mua' }];
    st.settings.docs = st.settings.docs.map(d => ({ ...d, insured: 'Nguyễn Văn Bí Mật', policyKind: 'term', coverage: 1500000000 }));
    st.goals.push({ ...st.goals[0], id: 'g_secret', name: 'Mua nhà Thảo Điền', type: 'house' });
    const S = I.App.normalizeLoaded(st); let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const topics = Object.keys(I.TopicBrief.TOPICS); const out = {};
    for (const t of topics) out[t] = [I.TopicBrief.build(S, t, {}), I.TopicBrief.build(S, t, { principles: true }), I.TopicBrief.build(S, t, { amounts: true, notes: true, principles: true })];
    const fuzz = [];
    for (let i = 0; i < 40; i++) { const n = Math.floor(rnd() * 9e9); const u = ['tr', 'triệu', 'tỷ', 'k', 'đ', '₫', ' nghìn'][i % 7]; const S2 = JSON.parse(JSON.stringify(S)); S2.settings.principles = [{ id: 'f', text: `Quy tắc ${n} và ${Math.floor(rnd() * 900) + 1}${u} cuối` }]; fuzz.push(I.TopicBrief.build(I.App.normalizeLoaded(S2), 'overview', { principles: true }).split('\n').find(l => l.startsWith('1. Quy tắc'))); }
    return { topics, out, fuzz, goalNames: S.goals.map(g => g.name).concat(S.debts.map(d => d.name)) };
  }, raw);
  assert.ok(['cfo_month', 'investment_committee', 'long_term'].every(t => r.topics.includes(t)));
  const MONEY = /\d{1,3}(\.\d{3})+\s?(đ|₫)|\d+([,.]\d+)?\s?(tr|triệu|tỷ)(?![a-zà-ỹ])/i;
  for (const t of r.topics) {
    const [off, prin, on] = r.out[t];
    assert.ok(off.split('\n').slice(0, 4).includes('## Kế hoạch tài chính của tôi (IPS)'), `${t}: IPS ở đầu`);
    for (const md of [off, prin]) { const bad = md.split('\n').filter(l => MONEY.test(l) && !/^\| [A-Z0-9]{2,6} \|/.test(l)); /* giá cổ phiếu là dữ liệu công khai; khối lượng vẫn ẩn */ assert.deepEqual(bad, [], `${t}: không có số tiền khi tắt`); }
    for (const n of r.goalNames) assert.ok(!off.includes(n), `${t}: không lộ tên "${n}" khi tắt số tiền`);
    for (const md of [off, prin, on]) { assert.ok(!md.includes('Nguyễn Văn Bí Mật'), `${t}: không xuất người được bảo hiểm`); assert.ok(!md.includes('0912345678'), `${t}: số điện thoại bị lọc`); }
    assert.ok(!off.includes('Không vay quá'), `${t}: nguyên tắc viết tay chỉ kèm khi bật`);
  }
  assert.match(r.out.overview[1], /1\. Không vay quá \[số tiền\], gọi \[số\] trước khi mua/);
  for (const l of r.fuzz) { assert.ok(l, 'dòng nguyên tắc có mặt'); assert.ok(!/\d{4,}/.test(l), l); assert.ok(!MONEY.test(l), l); }
});

test('P4-T4/T5/T6: Hồ sơ Demo — dữ liệu mẫu, không đồng bộ/PIN, xóa không đụng hồ sơ chính', { skip }, async () => {
  const A = await openApp(); const p = A.page;
  try {
    await p.evaluate(async raw => { const I = FinPilot._internal; I.App.state = I.App.normalizeLoaded(raw); await I.App.commit('seed', () => {}); await I.App.flush(); }, raw);
    // Bỏ qua: danh sách hồ sơ (cố ý thay đổi) và bộ nhớ đệm cổ tức công khai dùng chung mọi hồ sơ — tải ngầm sau khi mở app, máy chậm (CI) có thể ghi xen giữa 2 lần chụp.
    const SHARED = new Set(['finpilot.profiles.v1', 'finpilot.divdata.v1']);
    const snapLS = () => p.evaluate(shared => Object.fromEntries(Object.keys(localStorage).filter(k => !shared.includes(k)).sort().map(k => [k, localStorage.getItem(k)])), [...SHARED]);
    const snapIDB = () => p.evaluate(() => new Promise(res => { const q = indexedDB.open('FinPilotOffline'); q.onsuccess = () => { const db = q.result; const out = {}; const names = [...db.objectStoreNames]; let left = names.length; if (!left) { db.close(); return res(out); }
      for (const n of names) { const s = db.transaction(n).objectStore(n); const k = s.getAllKeys(); k.onsuccess = () => { const g = s.getAll(); g.onsuccess = () => { k.result.forEach((key, i) => { out[n + '/' + key] = JSON.stringify(g.result[i]); }); if (!--left) { db.close(); res(out); } }; }; } }; }));
    const ls0 = await snapLS(); const idb0 = await snapIDB();
    await Promise.all([p.waitForEvent('load'), p.evaluate(() => FinPilot._internal.Demo.open())]);
    await p.waitForFunction(() => window.FinPilot && FinPilot._internal.App.state && FinPilot._internal.App.state.accounts.length > 0, null, { timeout: 15000 });
    const d = await p.evaluate(async () => { const I = FinPilot._internal; await I.SyncService.autoStart(); let threw = false; try { await I.SyncService.connect(); } catch (e) { threw = true; }
      const A = I.Health.build(I.App.state).advice; const id = I.Profiles.activeId();
      return { id, demo: I.Profiles.isDemo(), lock: I.Lock.enabled(), threw, syncKey: localStorage.getItem('finpilot.sync.v1:' + id), banner: !!document.querySelector('.demo-banner'),
        top: A.top.map(x => x.id), reset: A.items.find(x => x.id.startsWith('rate_reset:')), every: A.items.every(x => x.evidence.length && x.action.route) }; });
    assert.equal(d.demo, true); assert.equal(d.lock, false); assert.equal(d.threw, true); assert.equal(d.banner, true);
    assert.equal(d.syncKey, null, 'P4-T5: không tạo cấu hình đồng bộ cho hồ sơ Demo');
    assert.ok(d.top.slice(0, 3).some(x => x.startsWith('rate_reset:')), 'P4-T6: hết ưu đãi lãi suất nằm trong top 3');
    assert.equal(d.reset.rule, null, 'chưa ký ngưỡng → rule = null'); assert.equal(d.reset.dueDate, '2027-02-02'); assert.equal(d.reset.impact.value, 1658067);
    assert.equal(d.every, true);
    await p.evaluate(() => { FinPilot._internal.Demo.remove(); }); await p.waitForSelector('.modal button:has-text("Xóa Demo")');
    await Promise.all([p.waitForEvent('load'), p.click('.modal button:has-text("Xóa Demo")')]);
    await p.waitForFunction(() => window.FinPilot && FinPilot._internal.App.state, null, { timeout: 15000 }); await p.waitForTimeout(500);
    const after = await p.evaluate(id => ({ prof: FinPilot._internal.Profiles.activeId(), list: FinPilot._internal.Profiles.list().map(x => x.id), left: Object.keys(localStorage).filter(k => k.endsWith(':' + id)) }), d.id);
    assert.deepEqual([after.prof, after.list, after.left], ['default', ['default'], []]);
    assert.deepEqual(await snapLS(), ls0, 'P4-T4: khóa localStorage của hồ sơ chính giữ nguyên từng byte');
    assert.deepEqual(await snapIDB(), idb0, 'P4-T4: dữ liệu IndexedDB của hồ sơ chính giữ nguyên, dữ liệu Demo đã xóa');
    assert.deepEqual(A.errors, []);
  } finally { await A.close(); }
});

test('v1.36.1: ẩn số tiền — không còn số tiền lộ trong câu chữ hay nhãn biểu đồ; số công khai (.pub) và ô nhập giữ nguyên', { skip }, async () => {
  const p = app.page; const errs0 = app.errors.length;
  const unit = await p.evaluate(async () => {
    const box = document.createElement('div'); box.innerHTML = '<p>còn 12 năm nếu giữ mức trả 24 tr/tháng, dư nợ 1.199.036.392 ₫ (−632k); 4 khoản trước 30%</p><p class="pub">Giảm trừ 15.500.000 ₫</p><textarea>5 tr</textarea>';
    document.body.append(box); await new Promise(r => setTimeout(r, 0));
    const m = [...box.querySelectorAll('.money')].map(x => x.textContent); const txt = box.querySelector('p').textContent; box.remove(); return { m, txt };
  });
  assert.deepEqual(unit.m, ['24 tr', '1.199.036.392 ₫', '−632k'], 'bọc đúng số tiền, không bọc "4 khoản"/"30%", bỏ qua .pub và textarea');
  assert.equal(unit.txt, 'còn 12 năm nếu giữ mức trả 24 tr/tháng, dư nợ 1.199.036.392 ₫ (−632k); 4 khoản trước 30%', 'chữ hiển thị không đổi');
  await p.evaluate(raw => { const I = FinPilot._internal; I.App.state = I.App.normalizeLoaded(raw); I.App.setPref('privacyMode', true); I.App.applyPrivacy(); }, raw);
  const RE = /\d{1,3}(\.\d{3})+\s?(₫|đ)|[+−-]?\d+([,.]\d+)?\s?(tr|triệu|tỷ|nghìn|k)(?![a-zà-ỹA-Z])/;
  const leaks = {};
  for (const [route, tab] of [['dashboard'], ['transactions'], ['accounts'], ['savings'], ['reports'], ['advisor', 'overview'], ['assets'], ['discipline'], ['layers'], ['health'], ['settings']]) {
    await p.evaluate(([r, t]) => { const I = FinPilot._internal; if (t) I.App.setPref('advTab', t); location.hash = '#/' + r; I.App.render(); document.querySelectorAll('details').forEach(d => { d.open = true; }); }, [route, tab]);
    await p.waitForTimeout(200);
    const l = await p.evaluate(src => { const RE = new RegExp(src); const out = []; const w = document.createTreeWalker(document.getElementById('app') || document.body, NodeFilter.SHOW_TEXT); let n;
      while ((n = w.nextNode())) { const el = n.parentElement; if (!el || !RE.test(n.nodeValue) || el.closest('.money,.pub,script,style,textarea,option,select')) continue; out.push(n.nodeValue.trim().slice(0, 80)); } return out; }, RE.source);
    if (l.length) leaks[route] = l;
  }
  assert.deepEqual(leaks, {}, 'không có số tiền nằm ngoài .money khi bật ẩn số tiền');
  await p.evaluate(() => { FinPilot._internal.Toast.show('Đã ghi 5.000.000 ₫'); }); await p.waitForTimeout(100);
  assert.ok(await p.evaluate(() => [...document.querySelectorAll('.money')].some(x => x.textContent === '5.000.000 ₫' && x.closest('.toast, #toast, [class*=toast]'))), 'thông báo nổi cũng được che');
  await p.evaluate(() => { const I = FinPilot._internal; I.App.setPref('privacyMode', false); I.App.applyPrivacy(); I.App.setPref('advTab', 'todo'); });
  assert.deepEqual(app.errors.slice(errs0), []);
});

/* ======================= v1.37 (schema v14) — Một sự thật & an toàn dữ liệu ======================= */
test('P5-T3: migration v13 → v14 — settings.retirement mặc định, giá trị sai bị bỏ; giả định cũ ở prefs.retire được chép vào dữ liệu 1 lần', { skip }, async () => {
  const p = app.page; const errs0 = app.errors.length;
  const r = await p.evaluate(async raw => {
    const I = FinPilot._internal; const a = I.App.normalizeLoaded(raw);
    const v13 = JSON.parse(JSON.stringify(a)); v13.meta.schemaVersion = 13; delete v13.settings.retirement;
    const b = I.App.normalizeLoaded(v13); const c = I.App.normalizeLoaded(JSON.parse(JSON.stringify(b)));
    const bad = JSON.parse(JSON.stringify(b)); bad.settings.retirement = { birthYear: 1890, retireAge: 58.5, lifeAge: 200, raisePct: 'x', returnPct: 7.25, returnPostPct: 99, spendPct: 5, pensionMonthly: -1 };
    const d = I.App.normalizeLoaded(bad).settings.retirement;
    // prefs.retire (v1.30–1.36) → settings.retirement
    I.App.state = I.App.normalizeLoaded(raw); I.App.setPref('retire', { age: '36', retire: '58', life: 85, inf: 4, raise: '6', ret: '9', retPost: '6', spend: '75', pension: 4000000 });
    const moved = await I.App.migrateRetirePrefs('2026-12-19'); const after = I.App.state.settings.retirement; const prefLeft = 'retire' in I.App.prefs;
    // lần 2: không có prefs → không làm gì; dữ liệu đã có giả định thì không ghi đè
    const again = await I.App.migrateRetirePrefs('2026-12-19');
    I.App.setPref('retire', { age: '20', retire: '40' }); const third = await I.App.migrateRetirePrefs('2026-12-19');
    return { schema: b.meta.schemaVersion, def: b.settings.retirement, idem: JSON.stringify(b) === JSON.stringify(c), errs: I.Validation.integrity(b).errors, d, moved, after, prefLeft, again, third, keep: I.App.state.settings.retirement.retireAge };
  }, raw);
  assert.ok(r.schema >= 14, 'schema ≥ 14 (v1.38 lên 15)');
  assert.deepEqual(r.def, { birthYear: null, retireAge: null, lifeAge: 85, raisePct: null, returnPct: null, returnPostPct: null, spendPct: 80, pensionMonthly: 0, gender: null, birthMonth: null, contribYears: null, avgSalary: null, contribOngoing: true }, 'không có tuổi nghỉ mặc định ngầm');
  assert.equal(r.idem, true); assert.deepEqual(r.errs, []);
  assert.deepEqual(r.d, { birthYear: null, retireAge: null, lifeAge: 85, raisePct: null, returnPct: 7.3, returnPostPct: null, spendPct: 80, pensionMonthly: 0, gender: null, birthMonth: null, contribYears: null, avgSalary: null, contribOngoing: true });
  assert.equal(r.moved, true);
  assert.deepEqual(r.after, { birthYear: 1990, retireAge: 58, lifeAge: 85, raisePct: 6, returnPct: 9, returnPostPct: 6, spendPct: 75, pensionMonthly: 4000000, gender: null, birthMonth: null, contribYears: null, avgSalary: null, contribOngoing: true });
  assert.equal(r.prefLeft, false, 'đã xóa khỏi tùy chọn thiết bị');
  assert.deepEqual([r.again, r.third, r.keep], [false, false, 58], 'không ghi đè giả định đã có trong dữ liệu');
  assert.deepEqual(app.errors.slice(errs0), []);
});

test('P5-T1/T4: một nguồn — thẻ 30 ngày = FinInputs.forecast; thẻ FI và thẻ nghỉ hưu cùng mốc; nhập giả định trên thẻ lưu vào dữ liệu', { skip }, async () => {
  const p = app.page; const errs0 = app.errors.length;
  const r = await p.evaluate(({ raw, today }) => {
    const I = FinPilot._internal; const st = I.App.normalizeLoaded(raw); const v = I.FinInputs.forecastView(st, today, 30); const f = I.FinInputs.forecast(st, today, 31);
    return { gone: typeof I.Planner.forecast, same: JSON.stringify(v.points.map(x => x.value)) === JSON.stringify(f.days.map(x => x.balance)), end: v.end, low: v.low,
      kinds: [...new Set(v.events.map(e => e.kind))].sort(), wk: I.Planner.week(st, today).fc ? 'old' : 'new' };
  }, { raw, today: TODAY });
  assert.equal(r.gone, 'undefined', 'Planner.forecast đã bỏ');
  assert.equal(r.same, true);
  assert.deepEqual([r.end, r.low], [123080770, { date: '2027-01-18', value: 123080770 }], 'cùng số với thẻ 90 ngày (v1.36 thẻ 30 ngày ghi 167.723.784)');
  assert.deepEqual(r.kinds, ['card', 'debt_payment', 'doc', 'expense', 'income', 'transfer'], 'gồm cả hạn thẻ và phí giấy tờ');
  await p.evaluate(raw => { const I = FinPilot._internal; I.App.state = I.App.normalizeLoaded(raw); I.App.setPref('advTab', 'overview'); location.hash = '#/advisor'; I.App.render(); }, raw);
  await p.waitForTimeout(300);
  assert.match(await p.locator('.card:has(h3.card-title:text-is("Dự phóng nghỉ hưu"))').innerText(), /Nhập năm sinh và tuổi dự định nghỉ/);
  await p.fill('input[name=rt_birthYear]', '1991'); await p.press('input[name=rt_birthYear]', 'Tab'); await p.waitForTimeout(400);
  await p.fill('input[name=rt_retireAge]', '60'); await p.press('input[name=rt_retireAge]', 'Tab'); await p.waitForTimeout(400);
  const s = await p.evaluate(() => { const I = FinPilot._internal; const R = I.FinInputs.retirement(I.App.state, '2026-12-19'); return { saved: I.App.state.settings.retirement, fiAge: R.retire && R.retire.fiAge, fiYears: R.fi.yearsToFI, fiCardAge: I.FinInputs.fi(I.App.state, '2026-12-19').fiAge }; });
  assert.deepEqual([s.saved.birthYear, s.saved.retireAge], [1991, 60]);
  assert.equal(s.fiAge, 35 + Math.ceil(s.fiYears)); assert.equal(s.fiCardAge, s.fiAge, 'thẻ FI và thẻ nghỉ hưu cùng một mốc');
  const txt = await p.locator('.card:has(h3.card-title:text-is("Dự phóng nghỉ hưu"))').innerText();
  assert.match(txt, new RegExp(`Mốc tự do tài chính\\s*${s.fiAge} tuổi`)); assert.match(txt, /Tài sản lúc 60 tuổi/);
  await p.fill('input[name=rt_retireAge]', '15'); await p.press('input[name=rt_retireAge]', 'Tab'); await p.waitForTimeout(400);
  assert.equal(await p.evaluate(() => FinPilot._internal.App.state.settings.retirement.retireAge), 60, 'giá trị ngoài khoảng bị từ chối');
  assert.deepEqual(app.errors.slice(errs0), []);
});

test('P5-T5: Trợ lý AI dùng chung nền với Gói cho Claude — IPS ở đầu, hàng đợi Việc cần làm, không số tiền khi tắt', { skip }, async () => {
  const r = await app.page.evaluate(raw => {
    const I = FinPilot._internal; const st = I.App.normalizeLoaded(raw); st.goals.push({ ...st.goals[0], id: 'g_s', name: 'Mua nhà Thảo Điền', type: 'house' });
    const S = I.App.normalizeLoaded(st);
    return { off: I.AIChat.context(S, { amounts: false, notes: false }), on: I.AIChat.context(S, { amounts: true, notes: false }), sys: I.AIChat.SYSTEM, top: I.Advice.queue(S).top.map(x => x.title) };
  }, raw);
  for (const md of [r.off, r.on]) {
    assert.ok(md.split('\n').slice(0, 4).includes('## Kế hoạch tài chính của tôi (IPS)'), 'IPS ở đầu');
    assert.ok(md.includes('## Hàng đợi việc MaiGenie xếp hạng'));
  }
  assert.ok(r.top.length > 0);
  const MONEY = /\d{1,3}(\.\d{3})+\s?(đ|₫)|\d+([,.]\d+)?\s?(tr|triệu|tỷ)(?![a-zà-ỹ])/i;
  assert.deepEqual(r.off.split('\n').filter(l => MONEY.test(l) && !/^\| [A-Z0-9]{2,6} \|/.test(l)), [], 'tắt số tiền: không có số tiền');
  assert.ok(!r.off.includes('Thảo Điền'), 'tắt số tiền: tên mục tiêu thay bằng nhãn loại');
  assert.match(r.on, /## Dự báo dòng tiền 30 ngày[\s\S]*123\.080\.770/, 'bật số tiền: dự báo 30 ngày cùng nguồn (không còn 167.723.784)');
  assert.match(r.sys, /Kế hoạch tài chính của tôi \(IPS\)/);
});

test('P5-T6: khóa Claude API theo hồ sơ, mã hóa dưới PIN; hồ sơ Demo không đọc/ghi key', { skip }, async () => {
  const A = await openApp(); const p = A.page; const KEY = 'sk-ant-' + 'a1B2'.repeat(10);
  try {
    const r = await p.evaluate(async KEY => {
      const I = FinPilot._internal; const out = {};
      await I.AIChat.setKey(KEY, true); out.plain = localStorage.getItem('finpilot.ai.key.v1') === KEY;
      await I.Lock.setup('246810'); await I.LockAdmin.rewrite(null);
      out.encrypted = I.AIChat.isEncrypted(); out.noPlainAnywhere = Object.keys(localStorage).every(k => !String(localStorage.getItem(k)).includes(KEY));
      I.AIChat.mem.key = null; await I.AIChat.loadKey(); out.reload = I.AIChat.getKey() === KEY;
      const k = I.Lock.key; I.Lock.key = null; await I.AIChat.loadKey(); out.locked = I.AIChat.getKey();
      await I.LockAdmin.rewrite(null); out.keptWhileLocked = I.AIChat.isEncrypted(); // đang khóa: không được xóa key đã lưu
      I.Lock.key = k; await I.AIChat.loadKey();
      // tắt PIN → key về dạng rõ, vẫn dùng được
      I.Lock.key = null; await I.LockAdmin.rewrite(k); localStorage.removeItem(I.Lock.lsKey()); out.afterDisable = localStorage.getItem('finpilot.ai.key.v1') === KEY;
      return out;
    }, KEY);
    assert.deepEqual(r, { plain: true, encrypted: true, noPlainAnywhere: true, reload: true, locked: '', keptWhileLocked: true, afterDisable: true });
    await Promise.all([p.waitForEvent('load'), p.evaluate(() => FinPilot._internal.Demo.open())]);
    await p.waitForFunction(() => window.FinPilot && FinPilot._internal.App.state && FinPilot._internal.Profiles.isDemo(), null, { timeout: 15000 });
    const d = await p.evaluate(async KEY => { const I = FinPilot._internal; const before = I.AIChat.getKey(); await I.AIChat.setKey(KEY, true);
      return { before, stored: Object.keys(localStorage).filter(k => k.startsWith('finpilot.ai.key.v1')), mainStill: localStorage.getItem('finpilot.ai.key.v1') === KEY }; }, KEY);
    assert.deepEqual(d, { before: '', stored: ['finpilot.ai.key.v1'], mainStill: true }, 'Demo không đọc key hồ sơ chính và không ghi key của mình');
    assert.deepEqual(A.errors, []);
  } finally { await A.close(); }
});

test('P5-T7/T8: sao lưu mã hóa — xuất qua giao diện, file không chứa chữ rõ; nhập lại đúng mật khẩu ra đúng dữ liệu, sai mật khẩu không đổi gì', { skip }, async () => {
  const p = app.page; const errs0 = app.errors.length; const PW = 'mat-khau-sao-luu-2026';
  await p.evaluate(raw => { const I = FinPilot._internal; I.App.state = I.App.normalizeLoaded(raw); I.App.setPref('backupEncrypt', true); location.hash = '#/data'; I.App.render(); }, raw);
  await p.waitForTimeout(200);
  assert.equal(await p.locator('input[name=backup_encrypt]').isChecked(), true);
  const [dl] = await Promise.all([p.waitForEvent('download'), (async () => { await p.click('button:has-text("Tải file sao lưu")'); await p.fill('input[name=bk_pass]', PW); await p.fill('input[name=bk_pass2]', PW); await p.click('button[name=bk_ok]'); })()]);
  assert.match(dl.suggestedFilename(), /_mahoa\.json$/);
  const text = fs.readFileSync(await dl.path(), 'utf8'); const o = JSON.parse(text);
  assert.equal(o.format, 'finpilot-backup-enc'); assert.ok(!('counts' in o) && !('data' in o));
  for (const w of ['Lương', 'Thẻ Visa', 'Ngân hàng chính', '55000000', 'transactions']) assert.ok(!text.includes(w), `file mã hóa không chứa "${w}"`);
  const r = await p.evaluate(async ({ text, PW }) => {
    const I = FinPilot._internal; const before = JSON.stringify(I.App.state); let wrong = null;
    try { await I.BackupCrypto.decrypt(JSON.parse(text), 'sai-mat-khau-0000'); } catch (e) { wrong = e.message; }
    const res = I.ImportExport.parse(await I.BackupCrypto.decrypt(JSON.parse(text), PW));
    const same = ['accounts', 'transactions', 'debts', 'goals', 'recurring'].every(c => JSON.stringify(res.dataset[c]) === JSON.stringify(I.App.state[c]));
    return { wrong, ok: res.ok, same, untouched: JSON.stringify(I.App.state) === before };
  }, { text, PW });
  assert.deepEqual(r, { wrong: 'Sai mật khẩu hoặc file đã hỏng — dữ liệu hiện tại không thay đổi.', ok: true, same: true, untouched: true });
  // nhập qua giao diện: tự nhận file mã hóa → hỏi mật khẩu → màn xem trước
  await p.evaluate(text => FinPilot._internal.Pages.importFile(new File([text], 'b_mahoa.json', { type: 'application/json' })), text);
  await p.waitForSelector('input[name=bk_pass]'); await p.fill('input[name=bk_pass]', PW); await p.click('button[name=bk_ok]');
  await p.waitForSelector('.modal:has-text("Thay thế toàn bộ")'); await p.keyboard.press('Escape');
  // file cũ dạng rõ vẫn nhập được
  assert.equal(await p.evaluate(() => { const I = FinPilot._internal; return I.ImportExport.parse(JSON.stringify(I.ImportExport.buildBackup(I.App.state))).ok; }), true);
  await p.evaluate(() => { FinPilot._internal.App.setPref('backupEncrypt', false); FinPilot._internal.Modal.closeAll && FinPilot._internal.Modal.closeAll(); });
  assert.deepEqual(app.errors.slice(errs0), []);
});

test('P5-T9: MoneyMask che cả ngoại tệ trong chữ tự viết', { skip }, async () => {
  const m = await app.page.evaluate(async () => {
    const box = document.createElement('div'); box.innerHTML = '<p>Sổ USD 5.000 USD, ví $1,200.50 và €300; tỷ giá USD hôm nay; 3 khoản</p>'; document.body.append(box);
    await new Promise(r => setTimeout(r, 0)); const out = [...box.querySelectorAll('.money')].map(x => x.textContent); box.remove(); return out;
  });
  assert.deepEqual(m, ['5.000 USD', '$1,200.50', '€300']);
});

test('P6-T2/T3: số đo kết quả — migration v14 → v15; "Đã làm" lưu số đo lúc đó, hoàn tác thì xóa; chốt 30/60 ngày đúng một lần; thẻ Kết quả hiện đủ', { skip }, async () => {
  const p = app.page; const errs0 = app.errors.length;
  const r = await p.evaluate(async raw => {
    const I = FinPilot._internal; const AS = () => I.Model.advisorState(I.App.state.settings.advisorState).outcomes;
    const v14 = JSON.parse(JSON.stringify(I.App.normalizeLoaded(raw))); v14.meta.schemaVersion = 14; delete v14.settings.advisorState.outcomes;
    const b = I.App.normalizeLoaded(v14);
    const bad = JSON.parse(JSON.stringify(b)); bad.settings.advisorState.outcomes = [{ id: 'x', at: 'hôm qua', key: 'lifeGap' }, { id: 'y', at: '2026-12-01', key: 'debt balance!' },
      { id: 'z', at: '2026-12-01', key: 'lifeGap', before: 'nhiều', unit: 'usd', goal: { op: '!=', value: 1 } }, { id: 'z', at: '2026-11-01', key: 'lifeGap' }];
    const d = I.App.normalizeLoaded(bad).settings.advisorState.outcomes;
    I.App.state = I.App.normalizeLoaded(raw); await I.App.commit('seed', () => {});
    await I.Advice.mark('high_rate:debt_card', 'done'); const o1 = AS();
    await I.Advice.mark('high_rate:debt_card', 'undo'); const o2 = AS();
    await I.Advice.mark('policy_untyped', 'done'); const o3 = AS(); // việc không có chỉ số đo được → không lưu số đo
    await I.App.commit('t', x => { const S = I.Model.advisorState(x.settings.advisorState);
      S.outcomes = [I.Model.outcome({ id: 'high_rate:debt_card', title: 'Nợ lãi cao: Thẻ Visa', key: 'debtBalance', ref: 'debt_card', unit: 'money', better: 'down', goal: { op: '<=', value: 0 }, before: 9000000, at: '2026-10-31' }),
        I.Model.outcome({ id: 'life_gap', title: 'Bảo vệ', key: 'lifeGap', unit: 'money', better: 'down', goal: { op: '<=', value: 0 }, before: 900000000, at: '2026-10-01' })]; x.settings.advisorState = S; });
    const n1 = await I.Advice.recordCheckpoints('2026-12-19'); const n2 = await I.Advice.recordCheckpoints('2026-12-19'); const o4 = AS();
    I.App.setPref('advTab', 'todo'); location.hash = '#/advisor'; I.App.render(); await new Promise(res => setTimeout(res, 50));
    const card = [...document.querySelectorAll('.card')].find(c => (c.querySelector('h3.card-title') || {}).textContent === 'Kết quả việc đã làm');
    const rows = card ? [...card.querySelectorAll('.oc-row')].map(x => ({ id: x.dataset.id, tags: [...x.querySelectorAll('.oc-tags .badge')].map(b => b.textContent) })) : null;
    return { schema: b.meta.schemaVersion, def: b.settings.advisorState.outcomes, errs: I.Validation.integrity(b).errors, d, o1, o2, o3, n1, n2, o4, rows };
  }, raw);
  assert.ok(r.schema >= 15); assert.deepEqual(r.def, []); assert.deepEqual(r.errs, []);
  assert.deepEqual(r.d, [{ id: 'z', title: '', key: 'lifeGap', ref: '', unit: 'money', better: 'up', goal: null, before: null, at: '2026-12-01', d30: null, d60: null }], 'mục sai kiểu bị bỏ; trùng id giữ 1');
  assert.deepEqual(r.o1, [{ id: 'high_rate:debt_card', title: 'Nợ lãi cao: Thẻ Visa', key: 'debtBalance', ref: 'debt_card', unit: 'money', better: 'down', goal: { op: '<=', value: 0 }, before: 4500000, at: '2026-12-19', d30: null, d60: null }]);
  assert.deepEqual([r.o2, r.o3], [[], []]);
  assert.deepEqual([r.n1, r.n2], [2, 0], 'chốt đúng một lần');
  const by = Object.fromEntries(r.o4.map(o => [o.id, o]));
  assert.deepEqual([by['high_rate:debt_card'].d30, by['high_rate:debt_card'].d60], [{ value: 4500000, on: '2026-12-19' }, null], '49 ngày: chỉ mốc 30');
  assert.deepEqual([by.life_gap.d30, by.life_gap.d60], [{ value: 864033081, on: '2026-12-19' }, { value: 864033081, on: '2026-12-19' }], 'mở app trễ: chốt cả hai mốc, ghi ngày chốt thật');
  assert.deepEqual(r.rows, [{ id: 'high_rate:debt_card', tags: ['Tốt lên', 'Chưa đạt điều kiện'] }, { id: 'life_gap', tags: ['Tốt lên', 'Chưa đạt điều kiện'] }]);
  assert.deepEqual(app.errors.slice(errs0), []);
});

test('P6-T4: Họp CFO tự kiểm — việc đạt điều kiện theo dữ liệu được gợi ý "Có vẻ đã xong"; chỉ khi bấm xác nhận mới thành Đã làm', { skip }, async () => {
  const p = app.page; const errs0 = app.errors.length;
  await p.evaluate(async raw => {
    const I = FinPilot._internal; I.App.state = I.App.normalizeLoaded(raw);
    const now = '2026-11-03T00:00:00.000Z';
    I.App.state.decisions.push(I.Model.decision({ id: 'dec_cfo_t', date: '2026-11-03', kind: 'other', fromRef: 'cfo:2026-11', thesis: 'Họp CFO tháng 11/2026 — 3 việc', wrongIf: '', reviewDate: '2026-12-01', createdAt: now, updatedAt: now,
      checks: [{ id: 'savings_rate', status: 'info', label: 'Tỷ lệ tiết kiệm — chưa đạt' }, { id: 'high_rate:debt_card', status: 'info', label: 'Nợ lãi cao: Thẻ Visa' }, { id: 'policy_untyped', status: 'info', label: '1 hợp đồng chưa chọn loại' }] }));
    await I.App.commit('seed', () => {}); I.App.setPref('advTab', 'cfo'); location.hash = '#/advisor'; I.App.render();
  }, raw);
  const row = id => p.locator(`.rule-row[data-id="${id}"]`).first();
  assert.match(await row('savings_rate').innerText(), /Có vẻ đã xong[\s\S]*Dữ liệu hiện tại — Tỷ lệ tiết kiệm: [\d,]+%[\s\S]*≥ 20%[\s\S]*đạt/);
  assert.match(await row('high_rate:debt_card').innerText(), /Chưa làm[\s\S]*Dữ liệu hiện tại — Dư nợ[\s\S]*chưa đạt/);
  assert.equal(await row('policy_untyped').locator('.cfo-data').count(), 0, 'việc không có chỉ số: không hiện dòng dữ liệu');
  const before = await p.evaluate(() => FinPilot._internal.App.state.settings.advisorState.done.savings_rate || null);
  assert.equal(before, null, 'chưa bấm thì chưa đánh dấu');
  await row('savings_rate').locator('button:has-text("Xác nhận đã làm")').click();
  await p.waitForFunction(() => !!FinPilot._internal.App.state.settings.advisorState.done.savings_rate, null, { timeout: 5000 });
  const after = await p.evaluate(() => { const S = FinPilot._internal.Model.advisorState(FinPilot._internal.App.state.settings.advisorState); return { done: S.done.savings_rate, oc: S.outcomes.find(o => o.id === 'savings_rate') }; });
  assert.equal(after.done, '2026-12-19');
  assert.equal(after.oc.title, 'Tỷ lệ tiết kiệm — chưa đạt'); assert.equal(after.oc.key, 'savingsRate'); assert.ok(after.oc.before >= 20);
  assert.match(await row('savings_rate').innerText(), /Đã làm/);
  assert.deepEqual(app.errors.slice(errs0), []);
});

test('P6-T5: nhắc từ hàng đợi cố vấn — khẩn nhắc ngay, quan trọng có hạn ≤ 30 ngày nhắc ở mốc 30/7/1, không số tiền trong thông báo, tắt được', { skip }, async () => {
  const r = await app.page.evaluate(async raw => {
    const I = FinPilot._internal; I.App.state = I.App.normalizeLoaded(raw);
    const mk = (id, severity, dueDate) => ({ id, severity, dueDate, area: 'debt', title: 'Việc ' + id, evidence: [{ label: 'Dư nợ', value: 123456789, money: true }, { label: 'Từ ngày', value: '08/01/2027' }], action: { label: 'Mở', route: 'assets' } });
    const orig = I.Advice.queue;
    I.Advice.queue = () => ({ items: [], top: [mk('a', 'critical'), mk('b', 'important', '2027-01-08'), mk('c', 'important', '2027-02-20')], rest: [mk('d', 'info', '2026-12-22')] });
    try {
      const k = (t, c = {}) => I.Notify.items(I.App.state, t, 10, { ...I.Notify.cfg(), ...c }).filter(x => x.key.startsWith('adv:'));
      const now = k('2026-12-19');
      return { now: now.map(x => x.key), bodies: now.map(x => x.title + ' ' + x.body), later: k('2027-01-02').map(x => x.key), last: k('2027-01-08').map(x => x.key), off: k('2026-12-19', { advice: false }).length, type: !!I.Notify.TYPES.advice };
    } finally { I.Advice.queue = orig; }
  }, raw);
  assert.deepEqual(r.now, ['adv:a:now', 'adv:b:30']);
  assert.deepEqual(r.later, ['adv:a:now', 'adv:b:7']); assert.deepEqual(r.last, ['adv:a:now', 'adv:b:1']);
  assert.ok(r.bodies.every(b => !/123[.,]?456/.test(b)), 'không đưa số tiền vào thông báo'); assert.match(r.bodies[1], /Còn 20 ngày \(hạn 08\/01\/2027\)/);
  assert.equal(r.off, 0); assert.equal(r.type, true);
});

test('P6-T6: báo cáo quý "Cố vấn đã làm được gì" — số đo thuần trên dữ liệu mẫu; trả trước có lãi tránh được (ước tính); quý trước qua năm đúng', { skip }, async () => {
  const p = app.page; const errs0 = app.errors.length;
  const r = await p.evaluate(async raw => {
    const I = FinPilot._internal; const st = I.App.normalizeLoaded(raw); const pick = q => ({ label: q.label, from: q.from, to: q.to, partial: q.partial, liquid: q.liquid, debt: q.debt, principal: q.principal, interest: q.interest, prepaid: q.prepaid, nPrepay: q.nPrepay, nEst: q.nEst });
    const q4 = pick(I.Advice.quarter(st, '2026-12-19', 0)); const wrap = pick(I.Advice.quarter(st, '2027-02-10', 1));
    const st2 = JSON.parse(JSON.stringify(st)); st2.transactions.push(I.Model.transaction({ id: 'txn_prepay_q', type: 'debt_payment', date: '2026-11-20', amount: 200000000, principal: 200000000, interest: 0, accountId: 'acc_sav', debtId: 'debt_home', prepay: true, createdAt: '2026-11-20T00:00:00.000Z', updatedAt: '' }));
    const s2 = I.App.normalizeLoaded(st2); const q = I.Advice.quarter(s2, '2026-12-19', 0); const R = I.FinInputs.prepay(s2, 'debt_home', 200000000, 'keepPayment', '2026-12-19');
    I.App.state = s2; await I.App.commit('seed', () => {}); I.App.setPref('advTab', 'todo'); I.App.setPref('advQuarterBack', 0); location.hash = '#/advisor'; I.App.render();
    const card = [...document.querySelectorAll('.card')].find(c => /^Cố vấn đã làm được gì — Quý 4\/2026$/.test((c.querySelector('h3.card-title') || {}).textContent || ''));
    return { q4, wrap, prepaid: q.prepaid, nPrepay: q.nPrepay, nEst: q.nEst, avoided: q.avoided, expect: R ? R.interestSaved : null, card: !!card, kpis: card ? card.querySelectorAll('.kpi').length : 0 };
  }, raw);
  assert.deepEqual(r.q4, { label: 'Quý 4/2026', from: '2026-10-01', to: '2026-12-19', partial: true, liquid: { start: 222461892, end: 249533311 }, debt: { start: 1231424663, end: 1199036392 }, principal: 49888271, interest: 22590310, prepaid: 0, nPrepay: 0, nEst: 0 });
  assert.deepEqual([r.wrap.label, r.wrap.from, r.wrap.to, r.wrap.partial], ['Quý 4/2026', '2026-10-01', '2026-12-31', false], 'quý trước của Q1/2027 là Q4/2026');
  assert.deepEqual([r.prepaid, r.nPrepay, r.nEst], [200000000, 1, 1]);
  assert.ok(r.avoided > 0 && r.avoided === Math.max(0, r.expect), 'lãi tránh được = FinEngine.prepayVsInvest trên dư nợ hiện tại');
  assert.equal(r.card, true); assert.equal(r.kpis, 5);
  assert.deepEqual(app.errors.slice(errs0), []);
});

/* ---------------- v1.39 — Nghỉ hưu kiểu Việt Nam & dải rủi ro ---------------- */
test('P7-T3: schema v16 — quy tắc BHXH mặc định cho số vàng; trường mới mặc định, sai bị bỏ; quy tắc hỏng về mặc định', { skip }, async () => {
  const r = await app.page.evaluate(raw => {
    const I = FinPilot._internal; const st = I.App.normalizeLoaded(raw); const R = st.settings.bhxhRules; const E = I.FinEngine;
    const bad = JSON.parse(JSON.stringify(raw)); bad.settings.retirement = { gender: 'x', birthMonth: 13, contribYears: 99, avgSalary: -5, contribOngoing: 'no' };
    bad.settings.ips = { returnVolPct: 0.5 }; bad.settings.bhxhRules = { ...R, rate: { m: { baseYears: 'x' } } };
    const b = I.App.normalizeLoaded(bad); const ok = JSON.parse(JSON.stringify(raw)); ok.settings.retirement = { gender: 'f', birthMonth: 4, contribYears: 8.456, avgSalary: 15000000, contribOngoing: false }; ok.settings.ips = { returnVolPct: 14.44 };
    const o = I.App.normalizeLoaded(ok);
    return { schema: st.meta.schemaVersion, id: R.id, errs: I.Validation.integrity(st).errors,
      ages: [['m', '1961-10'], ['f', '1970-09'], ['f', '1975-05']].map(([g, b]) => E.vnRetireAge({ gender: g, birthYM: b, rules: R })).map(x => [x.years, x.months, x.pensionYM]),
      rates: [['m', 17], ['m', 35], ['f', 15], ['f', 30]].map(([g, y]) => E.bhxhPension({ gender: g, birthYM: '1990-01', contribYears: y, avgSalary: 1e7, rules: R }).ratePct),
      badRet: b.settings.retirement, badVol: b.settings.ips.returnVolPct, badRules: JSON.stringify(b.settings.bhxhRules) === JSON.stringify(st.settings.bhxhRules),
      okRet: o.settings.retirement, okVol: o.settings.ips.returnVolPct };
  }, raw);
  assert.equal(r.schema, 16); assert.equal(r.id, 'vn_bhxh_2025'); assert.deepEqual(r.errs, []);
  assert.deepEqual(r.ages, [[60, 6, '2022-05'], [57, 8, '2028-06'], [60, 0, '2035-06']], 'khớp Phụ lục I NĐ 135/2020');
  assert.deepEqual(r.rates, [42, 75, 45, 75], 'Điều 66 khoản 1');
  assert.deepEqual([r.badRet.gender, r.badRet.birthMonth, r.badRet.contribYears, r.badRet.avgSalary, r.badRet.contribOngoing], [null, null, null, null, true]);
  assert.equal(r.badVol, null); assert.equal(r.badRules, true, 'quy tắc hỏng → về mặc định, không đoán');
  assert.deepEqual([r.okRet.gender, r.okRet.birthMonth, r.okRet.contribYears, r.okRet.avgSalary, r.okRet.contribOngoing, r.okVol], ['f', 4, 8.46, 15000000, false, 14.4]);
});

test('P7-T6: thẻ Dự phóng nghỉ hưu — ước tính BHXH, bắc cầu trước lương hưu, dải P10/P50/P90 tái lập; chưa có độ biến động thì không chạy', { skip }, async () => {
  const p = app.page; const errs0 = app.errors.length;
  await p.evaluate(async raw => {
    const I = FinPilot._internal; const st = I.App.normalizeLoaded(raw);
    st.settings.retirement = I.Model.retirement({ birthYear: 1986, birthMonth: 3, retireAge: 55, gender: 'm', contribYears: 12, avgSalary: 20000000, contribOngoing: true });
    st.settings.ips = I.Model.ips({ ...st.settings.ips, benchmarkTargetReturn: 10 });
    I.App.state = st; await I.App.commit('seed', () => {}); I.App.setPref('advTab', 'overview'); location.hash = '#/advisor'; I.App.render();
  }, raw);
  await p.waitForTimeout(300);
  const card = p.locator('.card:has(h3.card-title:text-is("Dự phóng nghỉ hưu"))');
  const s = await p.evaluate(() => { const I = FinPilot._internal; const X = I.FinInputs.retirement(I.App.state, '2026-12-19'); return { b: X.bhxh, r: X.retire, band: I.FinInputs.retirementBand(I.App.state, '2026-12-19').status }; });
  // Nam 3/1986: tuổi nghỉ 62 (sau lộ trình), hưởng từ 4/2048. Đóng 12 năm + (55 − 40,75) năm ≈ 26,3 năm → tỷ lệ 45% + 2% × 6,5 = 58%.
  assert.deepEqual([s.b.retireAgeLegal.years, s.b.pensionYM, s.b.contribAtPension, s.b.ratePct, s.b.monthly], [62, '2048-04', 26.3, 58, 11600000]);
  assert.equal(s.r.bridge.fromAge, 55); assert.equal(s.r.bridge.toAge, 62.08); assert.ok(s.r.bridge.need > 0);
  assert.equal(s.band, 'no_vol', 'chưa có độ biến động trong IPS → không chạy Monte Carlo');
  let txt = await card.innerText();
  assert.match(txt, /Ước tính — đối chiếu sổ BHXH và văn bản hiện hành/); assert.match(txt, /Bắc cầu 7,1 năm/); assert.match(txt, /hưởng từ tháng 04\/2048/);
  assert.match(txt, /đặt lợi suất mục tiêu và độ biến động/); assert.doesNotMatch(txt, /xác suất thành công \d|\d+% (đạt|thành công)/);
  await p.evaluate(async () => { const I = FinPilot._internal; await I.App.commit('vol', d => { d.settings.ips = I.Model.ips({ ...d.settings.ips, returnVolPct: 15 }); }); });
  await p.waitForTimeout(300);
  const t = await p.evaluate(() => { const I = FinPilot._internal; const a = I.FinInputs.retirementBand(I.App.state, '2026-12-19'); const st2 = JSON.parse(JSON.stringify(I.App.state)); const b = I.FinInputs.retirementBand(st2, '2026-12-19');
    return { status: a.status, same: JSON.stringify([a.p10, a.p50, a.p90]) === JSON.stringify([b.p10, b.p50, b.p90]), ordered: a.p10.every((v, i) => v <= a.p50[i] && a.p50[i] <= a.p90[i]), paths: a.paths }; });
  assert.deepEqual([t.status, t.same, t.ordered, t.paths], ['ok', true, true, 1000], 'seed cố định → mở lại cho cùng dải');
  txt = await card.innerText(); assert.match(txt, /Dải kết quả/); assert.match(txt, /P10[\s\S]*P50[\s\S]*P90/); assert.match(txt, /không phải xác suất thành công/);
  // Chưa đủ 15 năm: báo rõ, không có lương hưu, không có bắc cầu.
  await p.evaluate(async () => { const I = FinPilot._internal; await I.App.commit('short', d => { d.settings.retirement = I.Model.retirement({ ...d.settings.retirement, contribYears: 2, contribOngoing: false }); }); });
  await p.waitForTimeout(300);
  txt = await card.innerText(); assert.match(txt, /Chưa đủ 15 năm đóng/); assert.doesNotMatch(txt, /Bắc cầu/); assert.doesNotMatch(txt, /^null$/m, 'không in chữ null');
  await card.screenshot({ path: '/tmp/p7_retire.png' }).catch(() => {});
  assert.deepEqual(app.errors.slice(errs0), []);
});

test('P7-T7: Cài đặt → Thuế có quy tắc lương hưu BHXH sửa được; sửa tuổi gốc thì ước tính đổi theo; khôi phục mặc định', { skip }, async () => {
  const p = app.page; const errs0 = app.errors.length;
  await p.evaluate(async raw => { const I = FinPilot._internal; I.App.state = I.App.normalizeLoaded(raw); await I.App.commit('seed', () => {}); location.hash = '#/settings'; I.App.render(); }, raw);
  await p.waitForTimeout(300);
  const tab = p.locator('button:text-is("Thuế")'); if (await tab.count()) { await tab.first().click(); await p.waitForTimeout(200); }
  const card = p.locator('#sec-bhxh'); assert.equal(await card.count(), 1);
  assert.match(await card.innerText(), /Tuổi nghỉ nam: 60 tuổi 3 tháng năm 2021, \+3 tháng\/năm đến 62 tuổi/);
  await card.locator('button:has-text("Sửa")').click(); await p.waitForTimeout(200);
  await p.fill('input[name=m_cap]', '63-0'); await p.click('.modal button:text-is("Lưu")'); await p.waitForTimeout(400);
  const a = await p.evaluate(() => { const I = FinPilot._internal; const R = I.FinInputs.bhxhRules(I.App.state); return [R.age.m.capMonths, I.FinEngine.vnRetireAge({ gender: 'm', birthYM: '1990-06', rules: R }).years]; });
  assert.deepEqual(a, [756, 63]);
  await card.locator('button:has-text("Sửa")').click(); await p.waitForTimeout(200);
  await p.fill('input[name=f_basePct]', '150'); await p.click('.modal button:text-is("Lưu")'); await p.waitForTimeout(300);
  assert.equal(await p.evaluate(() => FinPilot._internal.FinInputs.bhxhRules(FinPilot._internal.App.state).rate.f.basePct), 45, 'tỷ lệ ngoài 0–100% bị từ chối, giữ nguyên');
  await p.click('.modal button:text-is("Hủy")'); await p.waitForTimeout(200);
  await p.evaluate(async () => { const I = FinPilot._internal; await I.App.commit('reset', d => { d.settings.bhxhRules = I.Model.bhxhRules(null); }); });
  assert.equal(await p.evaluate(() => FinPilot._internal.FinInputs.bhxhRules(FinPilot._internal.App.state).age.m.capMonths), 744);
  assert.deepEqual(app.errors.slice(errs0), []);
});

/* ---------------- v1.40 — Nhập liệu & hộ gia đình ---------------- */
test('P8-T1: đọc tin nhắn ngân hàng — 40/40 mẫu ẩn danh đúng số tiền, chiều, ngày (v1.39 đọc đúng 36/40); dán cả loạt cho cùng kết quả; tin OTP/khuyến mãi không thành giao dịch', { skip }, async () => {
  const C = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools/fixtures/sms_samples.json'), 'utf8'));
  const r = await app.page.evaluate(C => {
    const P = FinPilot._internal.SmsParse;
    const one = C.samples.map(s => { const p = P.parse(s.text, C.today); return { n: p.length, amount: p[0].amount, date: p[0].dateGuess ? null : p[0].date, acct: p[0].acct, desc: p[0].desc }; });
    const all = P.parse(C.samples.map(s => s.text).join('\n\n'), C.today).map(x => x.amount);
    return { one, all, neg: C.negatives.map(s => P.parse(s.text, C.today)[0].amount) };
  }, C);
  const bad = C.samples.map((s, i) => [s, r.one[i]]).filter(([s, x]) => x.n !== 1 || x.amount !== s.amount || x.date !== s.date).map(([s, x]) => `${s.bank}: ${JSON.stringify(x)}`);
  assert.deepEqual(bad, [], 'mọi mẫu đọc đúng');
  assert.deepEqual(r.all, C.samples.map(s => s.amount), 'dán cả loạt (cách nhau dòng trống) tách đúng từng tin');
  assert.ok(C.samples.every((s, i) => !s.acct || r.one[i].acct), 'tin có số tài khoản thì nhận ra đuôi tài khoản');
  assert.deepEqual(r.neg, C.negatives.map(() => null));
  assert.deepEqual(r.one.filter(x => /[\/:]\s*$|\d{1,2}\/\d{1,2}/.test(x.desc)).map(x => x.desc), [], 'nội dung không còn sót ngày giờ / dấu treo');
  assert.equal(r.one[28].desc, 'Bạn đã thanh toán thành công cho GRAB');
});

test('P8-T3: hộp duyệt — dán 3 tin: 1 khớp kỳ định kỳ chưa ghi, 1 trùng trong lần dán (bỏ chọn sẵn); nhập xong kỳ đó được tính là đã ghi', { skip }, async () => {
  const p = app.page; const errs0 = app.errors.length;
  await p.evaluate(async raw => { const I = FinPilot._internal; const st = I.App.normalizeLoaded(raw);
    st.transactions = st.transactions.filter(t => !(t.recurringId === 'rec_bill' && t.recurringDate === '2026-12-03'));
    I.App.state = I.App.normalizeLoaded(st); await I.App.commit('seed', () => {}); I.Pages.stmtImport({ sms: true }); }, raw);
  await p.waitForTimeout(200);
  const due0 = await p.evaluate(() => FinPilot._internal.Recurring.due(FinPilot._internal.App.state, '2026-12-19').map(o => o.rule.id + '@' + o.date));
  assert.deepEqual(due0, ['rec_bill@2026-12-03']);
  const msg = 'TK 0123xxx456|GD: -3,450,000VND 04/12/26 10:15|SD: 12,000,000VND|ND: THANH TOAN DIEN NUOC INTERNET T12';
  await p.selectOption('select[name=stmt_target]', 'a:acc_bank');
  await p.fill('textarea[name=stmt_paste]', [msg, msg, 'TK 0123xxx456|GD: -45,000VND 04/12/26 12:00|SD: 11,955,000VND|ND: CAFE'].join('\n\n'));
  await p.click('.modal button:has-text("Đọc dữ liệu")'); await p.waitForTimeout(300);
  const txt = await p.locator('.modal .stmt-table').innerText();
  assert.match(txt, /khớp định kỳ: Điện nước internet · kỳ 03\/12\/2026 · tiền lệch/); assert.match(txt, /trùng dòng 2 trong lần dán/);
  assert.match(await p.locator('.modal').innerText(), /2\/3 dòng được chọn[\s\S]*1 dòng khớp khoản định kỳ/);
  await p.click('.modal button:has-text("Nhập 2 giao dịch")'); await p.waitForTimeout(500);
  const r = await p.evaluate(() => { const I = FinPilot._internal; const st = I.App.state; const t = st.transactions.find(x => x.recurringId === 'rec_bill' && x.recurringDate === '2026-12-03');
    const rule = st.recurring.find(x => x.id === 'rec_bill');
    return { t: t && { amount: t.amount, date: t.date, cat: t.categoryId === rule.template.categoryId, tag: t.tags }, due: I.Recurring.due(st, '2026-12-19').length, n: st.transactions.filter(x => x.date === '2026-12-04' && x.tags.includes('tin-nhan')).length }; });
  assert.deepEqual(r, { t: { amount: 3450000, date: '2026-12-04', cat: true, tag: ['tin-nhan'] }, due: 0, n: 2 });
  assert.deepEqual(app.errors.slice(errs0), []);
});

test('P8-T4: xem chung hộ gia đình — mở file sao lưu của người kia (thường và mã hóa), cộng đúng, chỉ đọc: dữ liệu của bạn không đổi, tải lại là mất', { skip }, async () => {
  const p = app.page; const errs0 = app.errors.length;
  const prep = await p.evaluate(async raw => { const I = FinPilot._internal; I.Pages.household = null; I.App.state = I.App.normalizeLoaded(raw); await I.App.commit('seed', () => {});
    const other = I.App.normalizeLoaded(raw); other.settings.currencySymbol = '₫'; const plain = JSON.stringify(I.ImportExport.buildBackup(other));
    const enc = await I.BackupCrypto.encrypt(plain, 'matkhau-chung-123');
    I.App.setPref('advTab', 'overview'); location.hash = '#/advisor'; I.App.render();
    const me = I.FinInputs.member(I.App.state, '2026-12-19'); const them = I.FinInputs.member(I.App.normalizeLoaded(other), '2026-12-19');
    return { plain, enc, before: JSON.stringify(I.App.state), sum: I.FinEngine.householdSum([me, them]) }; }, raw);
  await p.waitForTimeout(300);
  const card = p.locator('.card:has(h3.card-title:text-is("Xem chung hộ gia đình"))');
  assert.match(await card.innerText(), /Mở file sao lưu của người kia/);
  await card.locator('input[name=hh_file]').setInputFiles({ name: 'vo_backup.json', mimeType: 'application/json', buffer: Buffer.from(prep.plain) }); await p.waitForTimeout(600);
  let txt = await card.innerText();
  assert.match(txt, /Tài sản ròng cả nhà/); assert.match(txt, /Bạn\s+Người kia\s+Cả nhà/); assert.match(txt, /vo_backup\.json/);
  const got = await p.evaluate(() => { const I = FinPilot._internal; return { part: I.Pages.household.part, me: I.FinInputs.member(I.App.state, '2026-12-19'), state: JSON.stringify(I.App.state), pref: JSON.stringify(I.App.prefs).includes('vo_backup') }; });
  assert.equal(I_sum(got), prep.sum.netWorth); assert.equal(got.state, prep.before, 'dữ liệu của bạn không đổi'); assert.equal(got.pref, false, 'không lưu vào tùy chọn');
  // File mã hóa: hỏi mật khẩu.
  await card.locator('input[name=hh_file]').setInputFiles({ name: 'vo_mahoa.json', mimeType: 'application/json', buffer: Buffer.from(prep.enc) }); await p.waitForTimeout(400);
  await p.fill('.modal input[type=password]', 'matkhau-chung-123'); await p.locator('.modal .btn-primary').last().click(); await p.waitForTimeout(2500);
  txt = await card.innerText(); assert.match(txt, /vo_mahoa\.json/);
  await card.locator('button:has-text("Bỏ dữ liệu người kia")').click(); await p.waitForTimeout(300);
  assert.match(await card.innerText(), /Mở file sao lưu của người kia/);
  assert.deepEqual(app.errors.slice(errs0), []);
  function I_sum(g) { return g.me.netWorth + g.part.netWorth; }
});

/* ---------------- v1.43 — Giọng nói & Nhập nhanh nhiều khoản ---------------- */
test('P9-T1: đọc câu nói — mọi câu mẫu đúng loại, số tiền, tài khoản, ngày; câu mơ hồ có nhắc; thiếu số tiền thì báo lỗi', { skip }, async () => {
  const C = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools/fixtures/voice_samples.json'), 'utf8'));
  const r = await app.page.evaluate(({ C, raw }) => {
    const I = FinPilot._internal, st = I.App.normalizeLoaded(raw);
    const Q = t => I.QuickAdd.parseMany(t, st, C.today).map(P => ({ type: P.type, amount: P.amount, cat: P.cat && P.cat.id, src: (P.card || P.acc || {}).id, to: P.to && P.to.id, debt: P.debt && P.debt.id, interest: P.interest, date: P.date, payee: P.payee, notes: P.notes, error: P.error,
      invalid: P.draft ? Object.values(I.Validation.transaction(P.draft, st)) : [], auto: !!P.draft }));
    return { s: C.samples.map(x => Q(x.text)), u: C.unsure.map(x => Q(x.text)), n: C.noAmount.map(Q) };
  }, { C, raw });
  const bad = C.samples.filter((s, i) => { const g = r.s[i]; return g.length !== s.items.length || g.some(x => x.error || x.invalid.length) || !s.items.every((e, j) => Object.entries(e).every(([k, v]) => g[j][k] === v)); }).map(s => s.text);
  assert.deepEqual(bad, []);
  assert.ok(r.s.flat().filter(x => x.type === 'debt_payment').every(x => !x.auto), 'trả nợ không bao giờ có bản nháp để tự lưu');
  assert.deepEqual(C.unsure.filter((s, i) => !r.u[i].some(x => x.notes.join(' ').includes(s.note))).map(s => s.text), []);
  assert.deepEqual(C.noAmount.filter((s, i) => !r.n[i].some(x => x.error)), []);
});

/** SpeechRecognition giả: mỗi lần start() phát một câu trong window.__say rồi tự kết thúc, như trình duyệt ngắt sau mỗi câu. */
const fakeSpeech = p => p.evaluate(() => {
  window.__say = []; window.__starts = 0;
  window.SpeechRecognition = window.webkitSpeechRecognition = class { start() { window.__starts++; const t = window.__say.shift(); this.live = true; if (t) this.tm = setTimeout(() => { this.onresult({ resultIndex: 0, results: [Object.assign([{ transcript: t }], { isFinal: true })] }); this.stop(); }, 30); } stop() { if (!this.live) return; this.live = false; setTimeout(() => this.onend(), 10); } };
  FinPilot._internal.App.setPref('voiceOk', true);
});

test('P9-T2: nói nhiều khoản — nghe qua nhiều lần ngắt câu, sửa/bỏ dòng, lưu một lần, hoàn tác một bước; trả nợ mở form chứ không tự ghi', { skip }, async () => {
  const p = app.page; const errs0 = app.errors.length; await fakeSpeech(p);
  await p.evaluate(async raw => { const I = FinPilot._internal; I.Modal.closeAll(); I.App.state = I.App.normalizeLoaded(raw); await I.App.commit('seed', () => {}); window.__n0 = I.App.state.transactions.length;
    window.__say = ['cà phê', 'hai mươi lăm nghìn', 'đổ xăng một trăm nghìn thẻ visa', 'gửi xe năm nghìn', 'trả nợ thẻ visa hai triệu']; I.Pages.voiceAdd(); }, raw);
  await p.waitForFunction(() => document.querySelectorAll('.voice-row').length === 4, null, { timeout: 5000 });
  assert.ok(await p.evaluate(() => window.__starts >= 5), 'tự nối lại sau mỗi lần trình duyệt ngắt câu');
  assert.ok(await p.locator('.voice-mic.on').count(), 'vẫn đang nghe tới khi người dùng dừng');
  await p.click('.voice-mic'); await p.waitForFunction(() => !document.querySelector('.voice-mic.on'));
  // nói thêm lượt hai: các dòng cũ giữ nguyên phần đã sửa
  await p.locator('.voice-row').nth(0).locator('input[name=v_amount]').fill('30k');
  await p.evaluate(() => { window.__say = ['hôm qua ăn trưa 60 nghìn']; }); await p.click('.voice-mic');
  await p.waitForFunction(() => document.querySelectorAll('.voice-row').length === 5);
  await p.click('.voice-mic'); await p.waitForFunction(() => !document.querySelector('.voice-mic.on'));
  await p.locator('.voice-row').nth(2).locator('button[aria-label="Bỏ khoản này"]').click();
  await p.locator('.voice-row').nth(0).locator('input[name=v_amount]').fill(''); assert.ok(await p.locator('.modal-foot .btn-primary').isDisabled(), 'thiếu số tiền thì không cho lưu');
  await p.locator('.voice-row').nth(0).locator('input[name=v_amount]').fill('30k');
  assert.equal(await p.locator('.modal-foot .btn-primary').innerText(), 'Lưu 3 khoản & mở form trả nợ');
  await p.click('.modal-foot .btn-primary'); await p.waitForSelector('#txn-form');
  const r = await p.evaluate(() => { const I = FinPilot._internal; const t = I.App.state.transactions; const f = document.querySelector('#txn-form').elements;
    return { n: t.length - window.__n0, last: t.slice(-3).map(x => [x.type, x.amount, x.accountId || x.debtId, x.date]).sort((a, b) => a[1] - b[1]), debt: f.debtId.value, principal: f.principal.value, voice: document.querySelectorAll('.voice-row').length }; });
  assert.deepEqual(r, { n: 3, last: [['expense', 30000, 'acc_bank', TODAY], ['expense', 60000, 'acc_bank', '2026-12-18'], ['expense', 100000, 'debt_card', TODAY]], debt: 'debt_card', principal: '2.000.000', voice: 0 });
  await p.evaluate(async () => { FinPilot._internal.Modal.closeAll(); await FinPilot._internal.App.undo(); });
  assert.equal(await p.evaluate(() => FinPilot._internal.App.state.transactions.length - window.__n0), 0, 'hoàn tác một bước bỏ cả 3 khoản, khoản trả nợ chưa hề được ghi');
  assert.deepEqual(app.errors.slice(errs0), []);
});

test('P9-T3: Nhập nhanh gõ nhiều khoản — xem trước từng khoản, Enter lưu tất cả; có khoản thiếu số tiền thì không lưu gì', { skip }, async () => {
  const p = app.page; const errs0 = app.errors.length;
  await p.evaluate(async raw => { const I = FinPilot._internal; I.Modal.closeAll(); I.App.state = I.App.normalizeLoaded(raw); await I.App.commit('seed', () => {}); window.__n0 = I.App.state.transactions.length; location.hash = '#/transactions'; I.App.render(); }, raw);
  const inp = p.locator('.qa-bar .qa-input'); await inp.fill('ăn trưa 60k và gửi xe'); await inp.press('Enter');
  const n = () => p.evaluate(() => FinPilot._internal.App.state.transactions.length - window.__n0);
  assert.equal(await n(), 0); assert.match(await p.locator('.qa-bar .qa-prev').innerText(), /Chưa thấy số tiền/);
  await inp.fill('cf 20k, chuyển 2 triệu từ ngân hàng sang tiền mặt'); assert.equal(await p.locator('.qa-bar .qa-item').count(), 2); await inp.press('Enter');
  await p.waitForFunction(() => FinPilot._internal.App.state.transactions.length - window.__n0 === 2);
  assert.deepEqual(await p.evaluate(() => { const t = FinPilot._internal.App.state.transactions.find(x => x.type === 'transfer' && x.amount === 2000000 && x.date === '2026-12-19'); return [t.accountId, t.toAccountId]; }), ['acc_bank', 'acc_cash']);
  assert.deepEqual(app.errors.slice(errs0), []);
});

test('v1.43: nút Hoàn tác sau Ghi nhanh thật sự bỏ giao dịch vừa ghi', { skip }, async () => {
  const p = app.page; const errs0 = app.errors.length;
  await p.evaluate(async raw => { const I = FinPilot._internal; I.Modal.closeAll(); I.App.state = I.App.normalizeLoaded(raw); await I.App.commit('seed', () => {}); window.__n0 = I.App.state.transactions.length; I.Forms.quickTxn(); }, raw);
  const n = () => p.evaluate(() => FinPilot._internal.App.state.transactions.length - window.__n0);
  await p.locator('#qt-form input.money-input, #qt-form input[name=amount]').first().fill('33k'); await p.locator('#qt-form .qt-cats button').first().click();
  await p.click('.modal-foot .btn-primary'); await p.waitForFunction(() => FinPilot._internal.App.state.transactions.length - window.__n0 === 1);
  await p.locator('.toast-action:has-text("Hoàn tác")').last().click(); await p.waitForFunction(() => FinPilot._internal.App.state.transactions.length === window.__n0);
  assert.equal(await n(), 0); assert.deepEqual(app.errors.slice(errs0), []);
});

test('v1.44: đổi tên thành MaiGenie — file sao lưu cũ vẫn mở được, nơi lưu dữ liệu không đổi', { skip }, async () => {
  const p = app.page;
  const r = await p.evaluate(raw => {
    const I = FinPilot._internal; const b = I.ImportExport.buildBackup(I.App.normalizeLoaded(raw));
    const old = { ...b, app: 'FinPilot Offline' }; delete old.format; const other = { ...old, app: 'App khác' };
    return { app: b.app, format: b.format, cur: I.ImportExport.parse(JSON.stringify(b)).ok, old: I.ImportExport.parse(JSON.stringify(old)).ok, other: I.ImportExport.parse(JSON.stringify(other)).ok,
      lock: I.Lock.lsKey(), title: document.title, brand: document.querySelector('.brand').textContent };
  }, raw);
  assert.deepEqual([r.app, r.format, r.cur, r.old, r.other], ['MaiGenie', 'finpilot-backup', true, true, false]);
  assert.ok(r.lock.startsWith('finpilot.lock.v1')); assert.ok(r.title.endsWith('MaiGenie')); assert.equal(r.brand, 'MaiGenieCố vấn tài chính AI');
  assert.ok((await p.evaluate(() => indexedDB.databases())).some(d => d.name === 'FinPilotOffline'), 'giữ nguyên tên cơ sở dữ liệu');
  assert.ok(await p.evaluate(async () => { const i = document.querySelector('.brand img'); await i.decode(); return i.naturalWidth > 0; }), 'logo hiển thị được');
});

test('v1.45: biểu đồ thu chi có tab Tháng khi xem kỳ một tháng — hiện 6 tháng đến tháng đang xem', { skip }, async () => {
  const p = app.page; const errs0 = app.errors.length;
  await p.evaluate(async raw => { const I = FinPilot._internal; I.Modal.closeAll(); I.App.state = I.App.normalizeLoaded(raw); await I.App.commit('seed', () => {}); I.App.setPref('period', { key: 'month', custom: null }); I.App.ui.bucketMode = null; I.App.ui.reportTab = 'income-expense'; location.hash = '#/reports'; I.App.render(); }, raw);
  const card = p.locator('.card', { hasText: 'Diễn biến thu chi' }).last();
  assert.deepEqual(await card.locator('.seg-btn').allInnerTexts(), ['Ngày', 'Tuần', 'Tháng']);
  await card.locator('.seg-btn', { hasText: 'Tháng' }).click();
  assert.match(await card.innerText(), /6 tháng đến tháng 12\/2026 · theo tháng/i);
  const r = await p.evaluate(() => {
    const { Ledger: L, App } = FinPilot._internal; const st = App.state; const b = L.buckets(st, '2026-12-01', '2026-12-31', 'month'); const t = L.totals(st, '2026-12-01', '2026-12-31');
    return { labels: b.items.map(i => i.label), last: [b.items[5].income, b.items[5].expense], tot: [t.income, t.expense], auto: L.buckets(st, '2026-12-01', '2026-12-31').mode,
      today: L.bucketModes('2026-12-19', '2026-12-19'), crossWeek: L.buckets(st, '2026-12-28', '2027-01-03', 'month').items.map(i => i.from + i.to).slice(-1),
      quarter: L.buckets(st, '2026-10-01', '2026-12-31', 'month').items.map(i => i.label) };
  });
  assert.deepEqual(r.labels, ['T7/26', 'T8/26', 'T9/26', 'T10/26', 'T11/26', 'T12/26']);
  assert.deepEqual(r.last, r.tot); assert.equal(r.auto, 'week'); assert.deepEqual(r.today, []);
  assert.deepEqual(r.crossWeek, ['2027-01-012027-01-31']); assert.deepEqual(r.quarter, ['T10/26', 'T11/26', 'T12/26']);
  await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(500); await card.scrollIntoViewIfNeeded();
  const tops = await card.locator('.seg-btn').evaluateAll(els => els.map(e => Math.round(e.getBoundingClientRect().top)));
  assert.equal(new Set(tops).size, 1, 'các tab nằm trên một dòng ở màn hình điện thoại');
  await p.evaluate(() => { FinPilot._internal.App.ui.bucketMode = null; });
  assert.deepEqual(app.errors.slice(errs0), []);
});
