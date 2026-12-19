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
