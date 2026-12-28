import test from 'node:test';
import assert from 'node:assert/strict';
import { matchedEntriesForBudget } from './budgetCarryForward.ts';

const dec = { year: 2026, month: 11 };
const budget = (category, extra = {}) => ({
  id: `b-${category}`, category, limit_amount: 1000, period: 'monthly',
  year: 2026, month: 11, linked_type: 'expenses', ...extra,
});
const used = (b, data) => matchedEntriesForBudget(b, data, dec)
  .reduce((sum, entry) => sum + entry.amount, 0);
const empty = {
  income: [], expenses: [], savingsTransactions: [], investmentTransactions: [],
  investmentAssetEvents: [], savings: [], investments: [], accounts: [], budgets: [],
};

test('Dec Digi Gold / ICICI Prudential / Nippon ₹1,000 budgets count ₹1,000 invested = 100% used', () => {
  const data = {
    ...empty,
    investments: [
      { id: 'digi', name: 'Digi Gold', type: 'Gold', initial_invested: 0, invested: 1000, date: '2026-12-05' },
      { id: 'icici', name: 'ICICI Prudential Bluechip Fund', type: 'Mutual Fund', initial_invested: 0, invested: 1000, date: '2026-12-05' },
      { id: 'nippon', name: 'Nippon India Large Cap Fund', type: 'Mutual Fund', initial_invested: 0, invested: 1000, date: '2026-12-05' },
    ],
    investmentTransactions: [
      { id: 't1', investment_id: 'digi', amount: 1000, date: '2026-12-05' },
      { id: 't2', investment_id: 'icici', amount: 1000, date: '2026-12-06' },
      { id: 't3', investment_id: 'nippon', amount: 1000, date: '2026-12-07' },
    ],
  };
  for (const category of [
    'Other & Emergency › Digi Gold',
    'Other & Emergency › ICICI Prudential Mutual Fund',
    'Other & Emergency › Nippon India Mutual Fund',
  ]) {
    const spent = used(budget(category), data);
    assert.equal(spent, 1000, category);
    assert.equal(Math.round((spent / 1000) * 100), 100, category);
    assert.equal(1000 - spent, 0, category);
  }
});

test('partial investment shows partial used; old-month investment excluded', () => {
  const data = {
    ...empty,
    investments: [{ id: 'digi', name: 'Digi Gold', type: 'Gold', date: '2026-11-05' }],
    investmentTransactions: [
      { id: 'nov', investment_id: 'digi', amount: 1000, date: '2026-11-05' },
      { id: 'dec', investment_id: 'digi', amount: 400, date: '2026-12-05' },
    ],
  };
  assert.equal(used(budget('Other & Emergency › Digi Gold'), data), 400);
});

test('simple holding starting amount counts in start month (no transactions)', () => {
  const data = {
    ...empty,
    investments: [{ id: 'digi', name: 'Digi Gold', type: 'Gold', initial_invested: 1000, invested: 1000, date: '2026-12-03' }],
  };
  assert.equal(used(budget('Other & Emergency › Digi Gold'), data), 1000);
  // January budget: starting amount was December, not counted again.
  assert.equal(used(budget('Other & Emergency › Digi Gold', { year: 2027, month: 0 }), data), 0);
});

test('asset purchase counts; sell/redemption never adds or goes negative', () => {
  const data = {
    ...empty,
    investments: [{ id: 'gold', name: 'Digi Gold', type: 'Gold', date: '2026-12-01' }],
    investmentTransactions: [
      { id: 'redeem', investment_id: 'gold', amount: -600, date: '2026-12-20', notes: 'Manual redemption: proceeds=650; realized=50' },
    ],
    investmentAssetEvents: [
      { id: 'buy', investment_id: 'gold', event_type: 'purchase', date: '2026-12-05', quantity: 0.5, unit_price: 2000, fees: 0, taxes: 0 },
      { id: 'sell', investment_id: 'gold', event_type: 'sale', date: '2026-12-21', quantity: 0.25, unit_price: 2100, fees: 0, taxes: 0 },
      { id: 'open', investment_id: 'gold', event_type: 'opening', date: '2026-12-01', quantity: 1, unit_price: 1900, fees: 0, taxes: 0 },
    ],
  };
  assert.equal(used(budget('Other & Emergency › Digi Gold'), data), 1000);
});

test('same purchase recorded as expense too is counted once, not double', () => {
  const data = {
    ...empty,
    investments: [{ id: 'digi', name: 'Digi Gold', type: 'Gold', date: '2026-12-05' }],
    investmentTransactions: [{ id: 't1', investment_id: 'digi', amount: 1000, date: '2026-12-05' }],
    expenses: [{
      id: 'e1', amount: 1000, date: '2026-12-05',
      category: 'Other & Emergency › Digi Gold', subcategory: 'Digi Gold',
    }],
  };
  assert.equal(used(budget('Other & Emergency › Digi Gold'), data), 1000);
});

test('linked investment budget counts buys and starting holding', () => {
  const linked = budget('Digi Gold', { linked_type: 'investment', linked_id: 'digi' });
  const withTx = {
    ...empty,
    investments: [{ id: 'digi', name: 'Digi Gold', type: 'Gold', date: '2026-12-05' }],
    investmentTransactions: [{ id: 't1', investment_id: 'digi', amount: 1000, date: '2026-12-05' }],
  };
  assert.equal(used(linked, withTx), 1000);
  const startingOnly = {
    ...empty,
    investments: [{ id: 'digi', name: 'Digi Gold', type: 'Gold', initial_invested: 1000, invested: 1000, date: '2026-12-05' }],
  };
  assert.equal(used(linked, startingOnly), 1000);
});

test('savings audit: name-matched goal deposits count net, bookkeeping excluded', () => {
  const data = {
    ...empty,
    savings: [{ id: 'emg', name: 'Emergency Fund', current: 10000, created_at: '2026-11-01' }],
    savingsTransactions: [
      { id: 's1', savings_goal_id: 'emg', amount: 1000, date: '2026-12-05' },
      { id: 's2', savings_goal_id: 'emg', amount: -200, date: '2026-12-10' },
      { id: 's3', savings_goal_id: 'emg', amount: 5000, date: '2026-12-11', notes: 'Goal allocation moved: ICICI to SBI' },
      { id: 's4', savings_goal_id: 'emg', amount: 7000, date: '2026-12-12', notes: 'Existing balance allocation: kept in SBI' },
    ],
  };
  assert.equal(used(budget('Other & Emergency › Emergency Fund'), data), 800);
  const linked = budget('Emergency Fund', { linked_type: 'savings', linked_id: 'emg' });
  assert.equal(used(linked, data), 800);
});

test('unrelated investment does not match a different budget name', () => {
  const data = {
    ...empty,
    investments: [{ id: 'icici-bank', name: 'ICICI Bank', type: 'Equity', date: '2026-12-05' }],
    investmentTransactions: [{ id: 't1', investment_id: 'icici-bank', amount: 1000, date: '2026-12-05' }],
  };
  assert.equal(used(budget('Other & Emergency › ICICI Prudential Mutual Fund'), data), 0);
});

test('main account exact: Dec buys before 28 Dec account reset still fill Dec budgets', () => {
  // Main account 28 Dec 2026: SBI/ICICI reset to current balance
  // (balance date 2026-12-28), Wallet opened 2026-12-19. Digi Gold
  // asset purchase ₹1,000 on 5 Dec; ICICI/Nippon statement
  // contributions ₹1,000 on 18 Dec. Budgets are expense-category
  // budgets named exactly after the investments. All showed ₹0 used
  // because the buys predate the reset balance dates.
  const data = {
    ...empty,
    accounts: [
      { id: 'sbi', openingBalance: 25140, openingBalanceDate: '2026-12-28' },
      { id: 'icici-bank', openingBalance: 1082, openingBalanceDate: '2026-12-28' },
      { id: 'wallet', openingBalance: 1000, openingBalanceDate: '2026-12-19' },
    ],
    investments: [
      { id: 'digi', name: 'Digi Gold', type: 'Gold', initial_invested: 1000, invested: 1000, date: '2026-12-05' },
      { id: 'icici-mf', name: 'ICICI Prudential Large Cap Fund Direct Growth', type: 'Mutual Fund', initial_invested: 0, invested: 12999.18, date: '2024-02-01', notes: 'Imported from mutual fund statement snapshots.' },
      { id: 'nippon-mf', name: 'Nippon India Multi Cap Fund Direct Growth', type: 'Mutual Fund', initial_invested: 0, invested: 33999.19, date: '2024-02-01', notes: 'Imported from mutual fund statement snapshots.' },
    ],
    investmentTransactions: [
      { id: 'c1', investment_id: 'icici-mf', amount: 1000, date: '2026-12-18', account_id: 'sbi', notes: 'Statement contribution: actual contribution for 2026-12-18' },
      { id: 'c2', investment_id: 'nippon-mf', amount: 1000, date: '2026-12-18', account_id: 'sbi', notes: 'Statement contribution: actual contribution for 2026-12-18' },
      // Snapshot bookkeeping on the same date must not double-count.
      { id: 'snap1', investment_id: 'icici-mf', amount: 1000, date: '2026-12-18', notes: 'Statement snapshot: invested=12999.18' },
      { id: 'snap2', investment_id: 'nippon-mf', amount: 0.05, date: '2026-12-18', notes: 'Statement snapshot: invested=33999.19' },
    ],
    investmentAssetEvents: [
      // Amount-only asset purchase variant: cost in total_value.
      { id: 'buy-digi', investment_id: 'digi', event_type: 'purchase', date: '2026-12-05', quantity: null, unit_price: null, total_value: 1000, fees: 0, taxes: 0, account_id: 'icici-bank' },
    ],
  };
  for (const category of [
    'Other & Emergency › Digi Gold',
    'Other & Emergency › ICICI Prudential Large Cap Fund Direct Growth',
    'Other & Emergency › Nippon India Multi Cap Fund Direct Growth',
  ]) {
    const spent = used(budget(category), data);
    assert.equal(spent, 1000, category);
    assert.equal(Math.round((spent / 1000) * 100), 100, category);
    assert.equal(1000 - spent, 0, category);
  }
});
