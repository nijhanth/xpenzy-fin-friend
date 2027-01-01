import assert from 'node:assert/strict';
import test from 'node:test';
import { matchedEntriesForBudget, yearlySavingsBudgetEntries } from './budgetCarryForward.ts';

const sum = (entries) => entries.reduce((total, entry) => total + entry.amount, 0);

// Exact reported case, 1 Jan 2027: Savings page Star/HDFC ₹8,000 of
// ₹11,000 and Emergency ₹17,000; Home yearly showed ₹9,000 / ₹22,000
// because the 28 Dec ICICI -> SBI allocation move destination leg
// (+₹1,000 / +₹1,000 / +₹5,000) counted as new saving.
const data = {
  income: [], expenses: [], investmentTransactions: [], investmentAssetEvents: [],
  savings: [
    { id: 'star', name: 'Star Health', current: 8000 },
    { id: 'hdfc', name: 'HDFC Term Insurance', current: 8000 },
    { id: 'emergency', name: 'Emergency Fund', current: 17000 },
  ],
  investments: [], accounts: [], budgets: [],
  savingsTransactions: [
    { id: 'e1', savings_goal_id: 'emergency', amount: 5000, date: '2026-11-30', notes: 'Existing balance allocation: set Emergency Fund to 5000' },
    { id: 'e2', savings_goal_id: 'emergency', amount: 5000, date: '2026-12-02' },
    { id: 'e3', savings_goal_id: 'emergency', amount: -5000, date: '2026-12-28', notes: 'Goal allocation moved: ICICI to SBI' },
    { id: 'e4', savings_goal_id: 'emergency', amount: 5000, date: '2026-12-28', notes: 'Goal allocation moved: ICICI to SBI' },
    { id: 'e5', savings_goal_id: 'emergency', amount: 7000, date: '2027-01-01' },
    { id: 's1', savings_goal_id: 'star', amount: 6000, date: '2026-12-01', notes: 'Existing balance allocation: set Star Health to 6000' },
    { id: 's2', savings_goal_id: 'star', amount: 1000, date: '2026-12-07' },
    { id: 's3', savings_goal_id: 'star', amount: -1000, date: '2026-12-28', notes: 'Goal allocation moved: ICICI to SBI' },
    { id: 's4', savings_goal_id: 'star', amount: 1000, date: '2026-12-28', notes: 'Goal allocation moved: ICICI to SBI' },
    { id: 's5', savings_goal_id: 'star', amount: 1000, date: '2027-01-01' },
    { id: 'h1', savings_goal_id: 'hdfc', amount: 6000, date: '2026-12-01', notes: 'Existing balance allocation: set HDFC Term Insurance to 6000' },
    { id: 'h2', savings_goal_id: 'hdfc', amount: 1000, date: '2026-12-07' },
    { id: 'h3', savings_goal_id: 'hdfc', amount: -1000, date: '2026-12-28', notes: 'Goal allocation moved: ICICI to SBI' },
    { id: 'h4', savings_goal_id: 'hdfc', amount: 1000, date: '2026-12-28', notes: 'Goal allocation moved: ICICI to SBI' },
    { id: 'h5', savings_goal_id: 'hdfc', amount: 1000, date: '2027-01-01' },
  ],
};
const yearly = (id, category, linked_id, month) => ({
  id, category, limit_amount: 11000, period: 'yearly', year: 2026, month,
  linked_type: 'savings', linked_id,
});

test('yearly Star/HDFC progress is ₹8,000, not ₹9,000', () => {
  assert.equal(sum(yearlySavingsBudgetEntries(yearly('b1', 'Star Health', 'star', 5), data, { year: 2027, month: 0 })), 8000);
  assert.equal(sum(yearlySavingsBudgetEntries(yearly('b2', 'HDFC Term Insurance', 'hdfc', 5), data, { year: 2027, month: 0 })), 8000);
});

test('yearly Emergency progress is ₹17,000, not ₹22,000', () => {
  assert.equal(sum(yearlySavingsBudgetEntries(
    { ...yearly('b3', 'Emergency Fund', 'emergency', 10), limit_amount: 150000 },
    data, { year: 2027, month: 0 })), 17000);
});

test('withdrawal subtracts and a move leg alone at the boundary adds nothing', () => {
  const d = { ...data, savingsTransactions: [
    { id: 'a', savings_goal_id: 'star', amount: 8000, date: '2026-06-01' },
    { id: 'b', savings_goal_id: 'star', amount: -2000, date: '2026-09-01', notes: 'Withdrawal' },
    { id: 'c', savings_goal_id: 'star', amount: 1000, date: '2027-05-31', notes: 'Goal allocation moved: ICICI to SBI' },
  ] };
  assert.equal(sum(yearlySavingsBudgetEntries(yearly('b1', 'Star Health', 'star', 5), d, { year: 2026, month: 5 })), 6000);
});

test('monthly matching unchanged: existing assignment is not month cash out', () => {
  const monthly = { id: 'm1', category: 'Star Health', limit_amount: 1000, period: 'monthly', year: 2026, month: 11, linked_type: 'savings', linked_id: 'star' };
  assert.equal(sum(matchedEntriesForBudget(monthly, data, { year: 2026, month: 11 })), 1000);
  assert.equal(yearlySavingsBudgetEntries(monthly, data, { year: 2026, month: 11 }), null);
});
