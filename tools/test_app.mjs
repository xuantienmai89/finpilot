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
  const P2 = { benchmarkSavingsRate: 5.5, benchmarkTargetReturn: null, maxSingleStockPct: null, maxSingleSectorPct: null, maxSingleStockPctNW: null, prepayRiskPremiumPct: null }; // trường v11–v12, mặc định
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
  assert.deepEqual(r.b, { signedAt: '2026-12-01T00:00:00.000Z', emergencyBasis: 'survival', maxDtiPct: 35, minDscr: null, inflationPct: 4, benchmarkSavingsRate: 5.5, benchmarkTargetReturn: null, maxSingleStockPct: null, maxSingleSectorPct: null, maxSingleStockPctNW: null, prepayRiskPremiumPct: null });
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
  assert.equal(r.schema, 12); assert.equal(r.prem, 1.6);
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
  assert.deepEqual(r.next, ['amber', 'debts']);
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
