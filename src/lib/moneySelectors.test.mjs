import test from 'node:test';
import assert from 'node:assert/strict';
import { moneyForRange } from './moneySelectors.ts';

test('Reports historical totals include pre-opening entries shown in breakdown', () => {
  const data = {
    accounts: [{ id: 'sbi', openingBalanceDate: '2026-12-28' }, { id: 'wallet', openingBalanceDate: '2026-11-01' }],
    income: [{ amount: 10000, date: '2026-11-05', accountId: 'sbi' }],
    expenses: [
      { amount: 2000, date: '2026-11-06', accountId: 'sbi' },
      { amount: 110, date: '2026-11-07', accountId: 'wallet' },
    ],
    savings: [], savingsTransactions: [], investments: [], investmentTransactions: [], investmentAssetEvents: [],
  };
  const flow = moneyForRange(data, '2026-11-01', '2026-11-30');
  assert.equal(flow.income, 0);
  assert.equal(flow.expenses, 110);
  const report = moneyForRange(data, '2026-11-01', '2026-11-30', { includePreOpeningHistory: true });
  assert.equal(report.income, 10000);
  assert.equal(report.expenses, 2110);
  assert.equal(report.cashLeft, 7890);
});
