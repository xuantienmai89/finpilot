#!/usr/bin/env node
// Sinh tools/fixtures/demo_state_v9.json — dữ liệu mẫu TẤT ĐỊNH theo cấu trúc v9 (FinPilot 1.32.x),
// dùng chung cho kiểm thử engine và kiểm thử mức app. Không phụ thuộc ngày chạy: mọi mốc tính từ TODAY cố định.
// Chạy: node tools/fixtures/build_demo_v9.mjs   (ghi đè file JSON; nhớ ghi lại snapshot nếu dữ liệu đổi)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TS = '2026-12-19T03:00:00.000Z';
const pad = n => String(n).padStart(2, '0');
const day = (ym, d) => `${ym}-${pad(d)}`;
const MONTHS = ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'];
const CUR = '2026-12'; // tháng hiện tại, dữ liệu tới 19/12

const pmt = (P, annualPct, n) => { const r = annualPct / 1200, f = Math.pow(1 + r, n); return Math.round((P * r * f) / (f - 1)); };

const txns = [];
let seq = 0;
const add = (t) => { seq++; txns.push({ id: `txn_${String(seq).padStart(4, '0')}`, payee: '', note: '', tags: [], reconciled: false, recurringId: '', recurringDate: '', createdAt: TS, updatedAt: TS, ...t }); };
const exp = (date, amount, categoryId, src, extra = {}) => add({ type: 'expense', date, amount, categoryId, ...(src.startsWith('debt_') ? { accountId: '', debtId: src } : { accountId: src, debtId: '' }), ...extra });

// ---------- Vay mua nhà: trả đúng lịch (lãi = dư nợ × 7,5%/12) ----------
const HOME0 = 1230000000, HOME_RATE = 7.5, HOME_TERM = 150;
const HOME_PMT = pmt(HOME0, HOME_RATE, HOME_TERM);
let homeBal = HOME0;
const homePay = (date) => {
  const interest = Math.round(homeBal * HOME_RATE / 1200); const principal = HOME_PMT - interest; homeBal -= principal;
  add({ type: 'debt_payment', date, amount: HOME_PMT, principal, interest, accountId: 'acc_bank', debtId: 'debt_home', recurringId: 'rec_home', recurringDate: date });
};

// ---------- Thẻ tín dụng: chốt sao kê ngày 25, trả toàn bộ sao kê ngày 10 tháng sau ----------
let cardStatement = 0; // dư nợ sao kê kỳ trước, trả vào ngày 10
const cardSpend = (date, amount, categoryId, extra) => { exp(date, amount, categoryId, 'debt_card', extra); };

for (const ym of [...MONTHS, CUR]) {
  const isCur = ym === CUR;
  // Trả thẻ ngày 10 (sao kê tháng trước)
  if (cardStatement > 0) add({ type: 'debt_payment', date: day(ym, 10), amount: cardStatement, principal: cardStatement, interest: 0, accountId: 'acc_bank', debtId: 'debt_card' });
  let spendOnCard = 0;
  const onCard = (d, amt, cat, extra) => { cardSpend(day(ym, d), amt, cat, extra); spendOnCard += amt; };

  exp(day(ym, 3), 3500000, 'cat_exp_services', 'acc_bank', { recurringId: 'rec_bill', recurringDate: day(ym, 3) });
  add({ type: 'income', date: day(ym, 5), amount: 55000000, accountId: 'acc_bank', categoryId: 'cat_inc_salary', recurringId: 'rec_salary', recurringDate: day(ym, 5) });
  add({ type: 'transfer', date: day(ym, 6), amount: 8000000, accountId: 'acc_bank', toAccountId: 'acc_inv', recurringId: 'rec_dca', recurringDate: day(ym, 6) });
  exp(day(ym, 2), 2000000, 'cat_exp_food', 'acc_cash');
  exp(day(ym, 9), 2000000, 'cat_exp_food', 'acc_bank');
  onCard(12, 1500000, 'cat_exp_transport');
  exp(day(ym, 14), 3000000, 'cat_exp_family', 'acc_bank');
  homePay(day(ym, 15));
  exp(day(ym, 16), 2000000, 'cat_exp_food', 'acc_bank');
  onCard(18, 3000000, 'cat_exp_shopping');
  if (!isCur) {
    exp(day(ym, 19), 600000, 'cat_exp_cafe', 'acc_cash');
    onCard(20, 500000, 'cat_exp_health');
    onCard(22, 1500000, 'cat_exp_entertain');
    exp(day(ym, 23), 2000000, 'cat_exp_food', 'acc_cash');
    add({ type: 'transfer', date: day(ym, 28), amount: 5000000, accountId: 'acc_bank', toAccountId: 'acc_cash' });
    if (ym === '2026-09') onCard(24, 15000000, 'cat_exp_shopping', { isOneOff: true, note: 'Laptop' });
  }
  cardStatement = spendOnCard;
}

// ---------- Đầu tư: mua FPT (07), MBB (09); cổ tức FPT (08) ----------
add({ type: 'investment', date: '2026-07-08', amount: 34500000, accountId: 'acc_inv', direction: 'out', symbol: 'FPT' });
add({ type: 'investment', date: '2026-09-08', amount: 22000000, accountId: 'acc_inv', direction: 'out', symbol: 'MBB' });
add({ type: 'income', date: '2026-08-20', amount: 600000, accountId: 'acc_inv', categoryId: 'cat_inc_dividend', symbol: 'FPT' });
add({ type: 'income', date: '2026-11-25', amount: 1250000, accountId: 'acc_sav', categoryId: 'cat_inc_invest', note: 'Lãi tiết kiệm' });

const recurring = [
  { id: 'rec_salary', name: 'Lương', frequency: 'monthly', interval: 1, startDate: '2026-06-05', endDate: '', active: true, template: { type: 'income', amount: 55000000, accountId: 'acc_bank', toAccountId: '', categoryId: 'cat_inc_salary', debtId: '', principal: 0, interest: 0, goalId: '', payee: '', note: '', tags: [] }, skipped: [], createdAt: TS, updatedAt: TS },
  { id: 'rec_bill', name: 'Điện nước internet', frequency: 'monthly', interval: 1, startDate: '2026-06-03', endDate: '', active: true, template: { type: 'expense', amount: 3500000, accountId: 'acc_bank', toAccountId: '', categoryId: 'cat_exp_services', debtId: '', principal: 0, interest: 0, goalId: '', payee: '', note: '', tags: [] }, skipped: [], createdAt: TS, updatedAt: TS },
  { id: 'rec_dca', name: 'DCA cổ phiếu', frequency: 'monthly', interval: 1, startDate: '2026-06-06', endDate: '', active: true, template: { type: 'transfer', amount: 8000000, accountId: 'acc_bank', toAccountId: 'acc_inv', categoryId: '', debtId: '', principal: 0, interest: 0, goalId: '', payee: '', note: '', tags: [] }, skipped: [], createdAt: TS, updatedAt: TS },
  { id: 'rec_home', name: 'Trả góp nhà', frequency: 'monthly', interval: 1, startDate: '2026-06-15', endDate: '', active: true, template: { type: 'debt_payment', amount: HOME_PMT, accountId: 'acc_bank', toAccountId: '', categoryId: '', debtId: 'debt_home', principal: HOME_PMT - 7400000, interest: 7400000, goalId: '', payee: '', note: '', tags: [] }, skipped: [], createdAt: TS, updatedAt: TS }
];

const acc = (id, name, type, openingBalance, extra = {}) => ({ id, name, type, openingBalance, startDate: '2026-06-01', description: '', active: true, layer: '', createdAt: TS, updatedAt: TS, ...extra });

const state = {
  meta: { schemaVersion: 9, appVersion: '1.32.1', createdAt: TS, revision: 1, updatedAt: TS },
  settings: {
    currencySymbol: '₫', defaultAccountId: 'acc_bank', pageSize: 25, savingsRateTarget: 20, emergencyTargetMonths: 6, compactCharts: true, showInsights: true, budgetCarryOver: true,
    defaultBudgets: [], shared: [], disciplineEpoch: 0, seeded: ['cafe'],
    layerPlan: { targets: { reserve: 20, defensive: 10, income: 15, growth: 45, risk: 10 }, band: 5, reserveMonths: 6, fxGoldMin: null, fxGoldMax: null, noFloatingDebt: false, includeUse: false, cashflowMin: null, lossLimitPct: 20, hurdle: 12 },
    principles: [], projection: { growth: {}, monthlyAdd: null, addLayer: '', rollover: false },
    waterfall: { enabled: true, minEmergencyMonths: 1.5, highInterestThreshold: 10, override: null },
    tagBudgets: [], docs: [{ id: 'doc_life', name: 'Bảo hiểm nhân thọ gia đình', kind: 'life_ins', due: '2027-01-08', repeat: 12, amount: 28000000, note: '' }],
    catRules: [], updatedAt: TS
  },
  categories: null, // điền bởi app (Defaults.categories) khi chuẩn hóa — xem bên dưới
  accounts: [
    acc('acc_cash', 'Tiền mặt', 'cash', 5000000),
    acc('acc_bank', 'Ngân hàng chính', 'bank', 60000000),
    acc('acc_sav', 'Quỹ dự phòng 6T', 'savings', 100000000, { bank: 'Vietcombank', termMonths: 6, rollover: 'all', layer: 'reserve' }),
    acc('acc_inv', 'Tài khoản chứng khoán', 'investment', 10000000)
  ],
  transactions: txns,
  budgets: [],
  assets: [
    { id: 'asset_gold', name: 'Vàng SJC', group: 'gold', purchaseValue: 40000000, purchaseDate: '2026-06-01', note: '', history: [{ date: '2026-06-01', value: 40000000, note: '' }, { date: '2026-12-01', value: 46000000, note: '' }], layer: '', createdAt: TS, updatedAt: TS },
    { id: 'asset_home', name: 'Căn hộ đang ở', group: 'realestate', purchaseValue: 3000000000, purchaseDate: '2026-05-15', note: '', history: [{ date: '2026-05-15', value: 3000000000, note: '' }], layer: '', createdAt: TS, updatedAt: TS }
  ],
  debts: [
    { id: 'debt_home', name: 'Vay mua nhà', type: 'bank', initialBalance: HOME0, interestRate: HOME_RATE, startDate: '2026-05-15', dueDate: '2038-11-15', termMonths: HOME_TERM, note: '', active: true, rateType: 'floating', adjustments: [], createdAt: TS, updatedAt: TS },
    { id: 'debt_card', name: 'Thẻ Visa', type: 'credit_card', initialBalance: 0, interestRate: 30, startDate: '2026-06-01', dueDate: '', termMonths: null, note: '', active: true, rateType: '', adjustments: [], stmtDay: 25, dueDay: 10, creditLimit: 100000000, createdAt: TS, updatedAt: TS }
  ],
  goals: [{ id: 'goal_ef', name: 'Quỹ dự phòng 6 tháng', type: 'emergency', target: 150000000, startDate: '2026-06-01', deadline: '2027-06-30', priority: 'high', status: 'active', mode: 'account', accountId: 'acc_sav', contributions: [], note: '', createdAt: TS, updatedAt: TS }],
  recurring,
  snapshots: [], allocations: [], commitLog: [], commitNotes: [],
  holdings: [
    { id: 'hld_acc_inv_FPT', accountId: 'acc_inv', symbol: 'FPT', qty: 300, avgCost: 115000, targetPct: null, manualPrice: 135000, manualPriceAt: TS, note: '', fairValue: null, buyBelow: null, valMethod: '', valDate: '', layer: '', valLink: '', valNote: '', sector: '', eps: null, trades: [{ id: 1, d: '2026-07-08', k: 'b', q: 300, p: 115000, f: 0, bq: 0, bc: null }], createdAt: TS, updatedAt: TS },
    { id: 'hld_acc_inv_MBB', accountId: 'acc_inv', symbol: 'MBB', qty: 1000, avgCost: 22000, targetPct: null, manualPrice: 25500, manualPriceAt: TS, note: '', fairValue: null, buyBelow: null, valMethod: '', valDate: '', layer: '', valLink: '', valNote: '', sector: '', eps: null, trades: [{ id: 2, d: '2026-09-08', k: 'b', q: 1000, p: 22000, f: 0, bq: 0, bc: null }], createdAt: TS, updatedAt: TS }
  ],
  decisions: [], metrics: [], sectors: [], tombstones: []
};

// Danh mục mặc định của v1.32.1 (chép từ Defaults.categories, giữ nguyên id để khớp).
const C = (id, name, kind, color, icon, system = false, extra = {}) => ({ id, name, kind, color, icon, active: true, system, passive: kind === 'income' && (id === 'cat_inc_invest' || id === 'cat_inc_dividend'), parentId: '', pinned: false, ...extra, updatedAt: '' });
state.categories = [
  C('cat_inc_salary', 'Lương', 'income', '#0b8f63', '💼'), C('cat_inc_bonus', 'Thưởng', 'income', '#16a34a', '🎁'), C('cat_inc_business', 'Kinh doanh', 'income', '#0d9488', '🏪'),
  C('cat_inc_invest', 'Lãi đầu tư', 'income', '#0891b2', '📈'), C('cat_inc_dividend', 'Cổ tức', 'income', '#0e7490', '💰'), C('cat_inc_other', 'Thu nhập khác', 'income', '#65a30d', '➕'),
  C('cat_exp_food', 'Ăn uống', 'expense', '#f97316', '🍜'), C('cat_exp_cafe', 'Cafe', 'expense', '#a16207', '☕', false, { parentId: 'cat_exp_food', pinned: true }),
  C('cat_exp_housing', 'Nhà ở', 'expense', '#8b5cf6', '🏠'), C('cat_exp_transport', 'Đi lại', 'expense', '#2563eb', '🚗'), C('cat_exp_family', 'Gia đình', 'expense', '#db2777', '👨‍👩‍👧'),
  C('cat_exp_health', 'Sức khỏe', 'expense', '#e11d48', '💊'), C('cat_exp_education', 'Giáo dục', 'expense', '#4f46e5', '📚'), C('cat_exp_shopping', 'Mua sắm', 'expense', '#c026d3', '🛍️'),
  C('cat_exp_entertain', 'Giải trí', 'expense', '#d97706', '🎬'), C('cat_exp_services', 'Dịch vụ & hóa đơn', 'expense', '#0891b2', '🧾'), C('cat_exp_interest', 'Trả lãi vay', 'expense', '#b91c1c', '🏦', true),
  C('cat_exp_other', 'Chi khác', 'expense', '#64748b', '📦')
];

const out = path.join(HERE, 'demo_state_v9.json');
fs.writeFileSync(out, JSON.stringify(state, null, 1) + '\n');
console.log(`Đã ghi ${path.relative(process.cwd(), out)}: ${txns.length} giao dịch, vay nhà còn ${homeBal.toLocaleString('vi-VN')} đ, PMT ${HOME_PMT.toLocaleString('vi-VN')} đ`);
