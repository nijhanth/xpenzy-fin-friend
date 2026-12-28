import assert from 'node:assert/strict';
import { budgetExtraWarning, monthFlowBreakdown, monthSelectionRange, reconcileAccountGoals, shiftMonthSelection } from './accountSummary.ts';

// Salary ₹38,000, budget plan ₹40,000 -> extra ₹2,000 from old balance.
assert.deepEqual(budgetExtraWarning(40000, 38000), {
  plan: 40000, income: 38000, extra: 2000, incomeMissing: false,
});
// Plan within income: no warning.
assert.equal(budgetExtraWarning(35000, 38000), null);
assert.equal(budgetExtraWarning(38000, 38000), null);
// Income not added yet: warn, never estimate income.
assert.deepEqual(budgetExtraWarning(40000, 0), {
  plan: 40000, income: 0, extra: 40000, incomeMissing: true,
});
// Test account: header goals ₹24,000/free ₹12,208, but account rows
// only assigned ₹7,000 and summed to free ₹29,208. The missing
// ₹17,000 is unassigned goals and must reconcile the two frees.
assert.deepEqual(reconcileAccountGoals({
  moneyNow: 36208, totalGoals: 24000, assignedGoals: 7000,
}), {
  moneyNow: 36208,
  totalGoals: 24000,
  assignedGoals: 7000,
  unassignedGoals: 17000,
  accountFree: 29208,
  freeToSpend: 12208,
});
// Fully assigned goals need no extra row.
assert.equal(reconcileAccountGoals({
  moneyNow: 27137, totalGoals: 24000, assignedGoals: 24000,
}).unassignedGoals, 0);

// December left is exact paise arithmetic, with saved breakdown.
assert.deepEqual(monthFlowBreakdown({
  income: 38000.50, expenses: 27902.25, savingsAdded: 7000, investmentsAdded: 2999.93,
}), {
  income: 38000.5,
  expenses: 27902.25,
  savingsAdded: 7000,
  investmentsAdded: 2999.93,
  saved: 9999.93,
  left: 98.32,
});
// Net withdrawals increase December left through the same formula.
assert.deepEqual(monthFlowBreakdown({
  income: 1000, expenses: 200, savingsAdded: -300, investmentsAdded: 100,
}), {
  income: 1000, expenses: 200, savingsAdded: -300, investmentsAdded: 100,
  saved: -200, left: 1000,
});
// Month swipe/arrows cross year boundaries both ways.
assert.deepEqual(shiftMonthSelection({ year: 2026, month: 11 }, 1), { year: 2027, month: 0 });
assert.deepEqual(shiftMonthSelection({ year: 2026, month: 0 }, -1), { year: 2025, month: 11 });
assert.deepEqual(shiftMonthSelection({ year: 2026, month: 11 }, -13), { year: 2025, month: 10 });
// Picker range is the whole selected month in any year, leap years too.
assert.deepEqual(monthSelectionRange({ year: 2026, month: 11 }), { start: '2026-12-01', end: '2026-12-31' });
assert.deepEqual(monthSelectionRange({ year: 2024, month: 1 }), { start: '2024-02-01', end: '2024-02-29' });
assert.deepEqual(monthSelectionRange({ year: 2030, month: 0 }), { start: '2030-01-01', end: '2030-01-31' });
console.log('accountSummary tests passed');
