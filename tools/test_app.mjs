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
  assert.equal(r.schema, 10);
  assert.deepEqual(r.ips, { signedAt: null, emergencyBasis: 'survival', maxDtiPct: null, minDscr: null, inflationPct: 4 });
  assert.equal(r.card.minPaymentPct, 5); assert.equal(r.card.includeInCardReserve, false); assert.equal('contractualPayment' in r.card, false);
  assert.equal('minPaymentPct' in r.bad, false); assert.equal('includeInCardReserve' in r.bad, false);
  assert.equal(r.loan.contractualPayment, 12700000); assert.equal('minPaymentPct' in r.loan, false);
  assert.equal(r.pay, true); assert.equal(r.exp, false);
  assert.deepEqual(r.ips2, { signedAt: '2026-12-01T00:00:00.000Z', emergencyBasis: 'total', maxDtiPct: 35, minDscr: 1.5, inflationPct: 4.5 });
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
