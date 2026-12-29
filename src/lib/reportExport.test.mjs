import assert from 'node:assert/strict';
import { buildExportSections, buildReportCsv, buildReportSheets, buildReportXlsx, rs } from './reportExport.ts';

// Test-account-like December fixture. Numbers must reconcile:
// income 38250 - expenses 26832 - savings 7000 - investments 3000 = 1418 left.
// Accounts 36208 - goals 24000 = 12208 free. Net worth given 75208.
const data = {
  reportType: 'overview', reportLabel: 'Overview',
  periodLabel: '1 Dec 2026 - 31 Dec 2026', generatedLabel: '29 Dec 2026',
  totals: {
    income: 38250, expenses: 26832, savingsAdded: 7000, investmentsAdded: 3000,
    cashLeft: 1418, savingsRatePercent: 26, accountsBalance: 36208, savings: 24000,
    freeBalance: 12208, investments: 39000, investmentsInvested: 36000,
    investmentsProfit: 3000, netWorth: 75208,
  },
  expenses: [
    { date: '28-12-2026', category: 'Food & Groceries', subcategory: 'Groceries', paymentMode: 'UPI', amount: 1200, notes: '' },
    { date: '27-12-2026', category: 'Transport & Vehicle', subcategory: 'Fuel', paymentMode: 'Cash', amount: 25632, notes: '=SUM(A1)' },
  ],
  income: [{ date: '01-12-2026', category: 'Salary', paymentMode: 'Bank', amount: 38250, notes: '' }],
  expensesByCategory: [
    { name: 'Transport & Vehicle', value: 25632, pct: 96, count: 1 },
    { name: 'Food & Groceries', value: 1200, pct: 4, count: 1 },
  ],
  incomeByCategory: [{ name: 'Salary', value: 38250, pct: 100, count: 1 }],
  savingsGoals: [{ name: 'Emergency Fund', saved: 10000, used: 0, available: 10000, target: 150000 }],
  savingsTarget: 150000, savingsGoalProgress: 7,
  investments: [{ name: 'Digi Gold', type: 'Gold', invested: 1000, current: 1100 }],
  investmentsByType: [{ name: 'Gold', value: 1100, pct: 100, count: 1, invested: 1000, gain: 100 }],
  paymentMethods: [{ name: 'UPI', value: 1200, pct: 2, count: 1 }],
  accountWise: [{ name: 'SBI', income: 38250, expenses: 26832, net: 11418, pct: 100, count: 3 }],
};

assert.equal(rs(38250), 'Rs 38,250');
assert.equal(rs(1417.62), 'Rs 1,417.62');

const sections = buildExportSections(data);
const titles = sections.map(s => s.title);
assert.ok(titles.includes('Summary - this period'));
assert.ok(titles.includes('Money today'));
assert.ok(!titles.some(t => /snapshot/i.test(t)), 'no snapshot jargon');
// No duplicate summary rows (old CSV repeated accounts/free balance).
const summaryLabels = sections.slice(0, 2).flatMap(s => s.rows.map(r => r[0]));
assert.equal(new Set(summaryLabels).size, summaryLabels.length);
// Totals rows reconcile with entries.
const expenseSection = sections.find(s => s.title.startsWith('All expense'));
assert.equal(expenseSection.totalRow[4], 26832);
const incomeSection = sections.find(s => s.title.startsWith('All income'));
assert.equal(incomeSection.totalRow[3], 38250);

const csv = buildReportCsv(data);
assert.ok(csv.startsWith('\uFEFF"Xpenzy Overview Report"'));
assert.ok(csv.includes('"Period","1 Dec 2026 - 31 Dec 2026"'));
assert.ok(csv.includes('"Left from this period (income - expenses - savings - investments)","1418"'));
assert.ok(csv.includes('"Free to spend (accounts - goals)","12208"'));
assert.ok(csv.includes('"Total","","","","26832","2 entries"'));
// Formula-injection guard kept.
assert.ok(csv.includes('"\'=SUM(A1)"'));
assert.ok(!/snapshot/i.test(csv));

const sheets = buildReportSheets(data);
assert.deepEqual(sheets.map(s => s.name), ['Summary', 'Expenses', 'Income', 'Savings Goals', 'Investments', 'Accounts']);
const xlsx = buildReportXlsx(data);
assert.equal(xlsx[0], 0x50); assert.equal(xlsx[1], 0x4b); // PK zip
assert.ok(xlsx.length > 2000);
console.log('reportExport tests passed');
