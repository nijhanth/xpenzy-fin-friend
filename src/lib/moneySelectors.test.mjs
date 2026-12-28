import test from 'node:test';
import assert from 'node:assert/strict';
import { moneyForRange } from './moneySelectors.ts';

test('period flow includes entries dated in period even after account reset', () => {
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
  assert.equal(flow.income, 10000);
  assert.equal(flow.expenses, 2110);
  assert.equal(flow.cashLeft, 7890);
  const report = moneyForRange(data, '2026-11-01', '2026-11-30', { includePreOpeningHistory: true });
  assert.deepEqual(report, flow);
});

test('main Dec flow: buys before 28 Dec reset count, snapshot excluded, left reconciles', () => {
  // Main account: SBI/ICICI reset to current balance 28 Dec 2026.
  // Dec salary/expenses/savings and investment buys (Digi Gold asset
  // purchase 5 Dec, ICICI/Nippon statement contributions 18 Dec) all
  // predate the reset, but December flow must still show them.
  const data = {
    accounts: [
      { id: 'sbi', openingBalance: 25140, openingBalanceDate: '2026-12-28' },
      { id: 'icici-bank', openingBalance: 1082, openingBalanceDate: '2026-12-28' },
      { id: 'wallet', openingBalance: 1000, openingBalanceDate: '2026-12-19' },
    ],
    income: [{ amount: 38250, date: '2026-12-01', accountId: 'sbi' }],
    expenses: [{ amount: 26832.38, date: '2026-12-10', accountId: 'sbi' }],
    savings: [
      { id: 'emergency', current: 10000 },
      { id: 'star', current: 7000 },
      { id: 'hdfc', current: 7000 },
    ],
    savingsTransactions: [
      { savings_goal_id: 'emergency', amount: 5000, date: '2026-11-30', destination_account_id: 'sbi', notes: 'Existing balance allocation: assigned' },
      { savings_goal_id: 'star', amount: 6000, date: '2026-12-01', destination_account_id: 'sbi', notes: 'Existing balance allocation: assigned' },
      { savings_goal_id: 'hdfc', amount: 6000, date: '2026-12-01', destination_account_id: 'sbi', notes: 'Existing balance allocation: assigned' },
      { savings_goal_id: 'emergency', amount: 5000, date: '2026-12-02', destination_account_id: 'icici-bank' },
      { savings_goal_id: 'star', amount: 1000, date: '2026-12-07', destination_account_id: 'icici-bank' },
      { savings_goal_id: 'hdfc', amount: 1000, date: '2026-12-07', destination_account_id: 'icici-bank' },
    ],
    investments: [
      { id: 'digi', initial_invested: 1000, invested: 1000, date: '2026-12-05' },
      { id: 'icici-mf', initial_invested: 0, invested: 12999.18, date: '2024-02-01', notes: 'Imported from mutual fund statement snapshots.' },
      { id: 'nippon-mf', initial_invested: 0, invested: 33999.19, date: '2024-02-01', notes: 'Imported from mutual fund statement snapshots.' },
    ],
    investmentTransactions: [
      { investment_id: 'icici-mf', amount: 1000, date: '2026-12-18', account_id: 'sbi', notes: 'Statement contribution: actual contribution for 2026-12-18' },
      { investment_id: 'nippon-mf', amount: 1000, date: '2026-12-18', account_id: 'sbi', notes: 'Statement contribution: actual contribution for 2026-12-18' },
      { investment_id: 'icici-mf', amount: 1000, date: '2026-12-18', account_id: 'sbi', notes: 'Statement snapshot: invested=12999.18' },
      { investment_id: 'nippon-mf', amount: 0.05, date: '2026-12-18', account_id: 'sbi', notes: 'Statement snapshot: invested=33999.19' },
    ],
    investmentAssetEvents: [
      { investment_id: 'digi', event_type: 'purchase', date: '2026-12-05', quantity: null, unit_price: null, total_value: 1000, fees: 0, taxes: 0, account_id: 'icici-bank' },
    ],
  };
  const flow = moneyForRange(data, '2026-12-01', '2026-12-31');
  assert.equal(flow.income, 38250);
  assert.equal(flow.expenses, 26832.38);
  assert.equal(flow.savingsAdded, 7000);
  assert.equal(flow.investmentsAdded, 3000);
  assert.equal(flow.setAside, 10000);
  assert.equal(Math.round(flow.cashLeft * 100) / 100, 1417.62);
});

test('sells and redemptions net against investments added in period', () => {
  const data = {
    accounts: [{ id: 'sbi', openingBalanceDate: '2026-12-28' }],
    income: [{ amount: 10000, date: '2026-12-01', accountId: 'sbi' }],
    expenses: [],
    savings: [], savingsTransactions: [],
    investments: [{ id: 'gold', initial_invested: 0, invested: 1000, date: '2026-11-01' }],
    investmentTransactions: [
      { investment_id: 'gold', amount: 1000, date: '2026-12-05', account_id: 'sbi' },
      // Redeemed basis 600, proceeds actually received 650.
      { investment_id: 'gold', amount: -600, date: '2026-12-20', account_id: 'sbi', notes: 'Manual redemption: proceeds=650; realized=50' },
    ],
    investmentAssetEvents: [
      { investment_id: 'gold', event_type: 'sale', date: '2026-12-21', quantity: 0.1, unit_price: 1000, fees: 0, taxes: 0, account_id: 'sbi' },
    ],
  };
  const flow = moneyForRange(data, '2026-12-01', '2026-12-31');
  assert.equal(flow.investmentsAdded, 250); // 1000 - 650 - 100
  assert.equal(flow.cashLeft, 9750);
});
