import assert from 'node:assert/strict';
import { accountExtraBreakup, budgetExtraWarning, currentLendBorrowRows, monthFlowBreakdown, monthLendBorrowFlow, monthSelectionRange, reconcileAccountGoals, shiftMonthSelection } from './accountSummary.ts';

// Salary ₹38,000, budget plan ₹40,000 -> extra ₹2,000 from old balance.
assert.deepEqual(budgetExtraWarning(40000, 38000), {
  plan: 40000, income: 38000, extra: 2000, incomeMissing: false,
});
// Account-wise extra: Dec plan ₹40,333, income ₹38,250, extra
// ₹2,083 comes from the account with most free balance first.
assert.deepEqual(accountExtraBreakup(2083, [
  { id: 'sbi', name: 'SBI', free: 1140 },
  { id: 'icici', name: 'ICICI', free: 29576 },
  { id: 'wallet', name: 'Wallet', free: 915 },
]), {
  rows: [{ id: 'icici', name: 'ICICI', free: 29576, amount: 2083 }],
  allocated: 2083, shortfall: 0,
});
// Extra bigger than one account free splits to next account and
// rows + shortfall reconcile to the extra total.
assert.deepEqual(accountExtraBreakup(5000, [
  { id: 'sbi', name: 'SBI', free: 1140 },
  { id: 'icici', name: 'ICICI', free: 1082 },
  { id: 'wallet', name: 'Wallet', free: 915 },
]), {
  rows: [
    { id: 'sbi', name: 'SBI', free: 1140, amount: 1140 },
    { id: 'icici', name: 'ICICI', free: 1082, amount: 1082 },
    { id: 'wallet', name: 'Wallet', free: 915, amount: 915 },
  ],
  allocated: 3137, shortfall: 1863,
});
// Unassigned goals lower true free: allocation capped, goal money
// is never suggested, shortfall shows the rest.
assert.deepEqual(accountExtraBreakup(2083, [
  { id: 'icici', name: 'ICICI', free: 29576 },
], 1000), {
  rows: [{ id: 'icici', name: 'ICICI', free: 29576, amount: 1000 }],
  allocated: 1000, shortfall: 1083,
});
// Negative/zero free accounts are skipped.
assert.equal(accountExtraBreakup(100, [{ id: 'a', name: 'A', free: -50 }]).shortfall, 100);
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
// To receive ₹2,100 is with a friend, not in accounts: Money now
// stays ₹27,137 (never ₹29,237) and Free stays ₹3,137.
assert.deepEqual(reconcileAccountGoals({
  moneyNow: 27137, totalGoals: 24000, assignedGoals: 24000, toReceive: 2100, toPay: 0,
}), {
  moneyNow: 27137, totalGoals: 24000, assignedGoals: 24000,
  unassignedGoals: 0, accountFree: 3137, freeToSpend: 3137,
});

// December left is exact paise arithmetic, with saved breakdown.
assert.deepEqual(monthFlowBreakdown({
  income: 38000.50, expenses: 27902.25, savingsAdded: 7000, investmentsAdded: 2999.93,
}), {
  income: 38000.5,
  expenses: 27902.25,
  savingsAdded: 7000,
  investmentsAdded: 2999.93,
  lendBorrow: { lent: 0, borrowed: 0, returned: 0, paidBack: 0, net: 0 },
  saved: 9999.93,
  left: 98.32,
});
// Net withdrawals increase December left through the same formula.
assert.deepEqual(monthFlowBreakdown({
  income: 1000, expenses: 200, savingsAdded: -300, investmentsAdded: 100,
}), {
  income: 1000, expenses: 200, savingsAdded: -300, investmentsAdded: 100,
  lendBorrow: { lent: 0, borrowed: 0, returned: 0, paidBack: 0, net: 0 },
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
// Lent ₹5,000 to a friend in Dec, still not received: current
// To receive shows Friend ₹5,000; Dec flow Lent -₹5,000 changes
// Left, never expenses/income.
const lendEntries = [
  { id: 'e1', direction: 'lend', person_name: 'Arun', principal: 5000, entry_date: '2026-12-10', due_date: '2027-01-10' },
  { id: 'e2', direction: 'borrow', person_name: 'Bala', principal: 3000, entry_date: '2026-12-05', due_date: null },
  { id: 'e3', direction: 'lend', person_name: 'Arun', principal: 1000, entry_date: '2026-11-20', due_date: null },
  { id: 'e4', direction: 'lend', person_name: 'Settled', principal: 2000, entry_date: '2026-12-01', due_date: null },
];
const lendPayments = [
  { entry_id: 'e3', amount: 400, payment_date: '2026-12-15' },
  { entry_id: 'e2', amount: 1000, payment_date: '2026-12-20' },
  { entry_id: 'e4', amount: 2000, payment_date: '2026-12-02' },
];
assert.deepEqual(currentLendBorrowRows(lendEntries, lendPayments), {
  toReceive: [{ direction: 'lend', personName: 'Arun', outstanding: 5600, latestDate: '2026-12-10', dueDate: '2027-01-10' }],
  toPay: [{ direction: 'borrow', personName: 'Bala', outstanding: 2000, latestDate: '2026-12-05', dueDate: null }],
  totalToReceive: 5600,
  totalToPay: 2000,
});
assert.deepEqual(currentLendBorrowRows([], []), { toReceive: [], toPay: [], totalToReceive: 0, totalToPay: 0 });
// Dec movement only: lent 5000+2000, borrowed 3000, returned
// 400+2000, paid back 1000 -> net -2600 on Left.
const decLendBorrow = monthLendBorrowFlow(lendEntries, lendPayments, '2026-12-01', '2026-12-31');
assert.deepEqual(decLendBorrow, { lent: 7000, borrowed: 3000, returned: 2400, paidBack: 1000, net: -2600 });
const decFlow = monthFlowBreakdown({
  income: 38250, expenses: 26832.38, savingsAdded: 7000, investmentsAdded: 3000,
  lendBorrow: decLendBorrow,
});
assert.equal(decFlow.expenses, 26832.38);
assert.equal(decFlow.income, 38250);
assert.equal(decFlow.left, -1182.38);
// Return month: friend gives ₹5,000 back in Jan -> Jan Left +₹5,000.
assert.deepEqual(
  monthLendBorrowFlow(lendEntries, [{ entry_id: 'e1', amount: 5000, payment_date: '2027-01-10' }], '2027-01-01', '2027-01-31'),
  { lent: 0, borrowed: 0, returned: 5000, paidBack: 0, net: 5000 });
console.log('accountSummary tests passed');

// Accounts ₹29,237 with ₹2,100 lent before the reset date but entered
// after it (never deducted): Money now ₹27,137, Free ₹3,137.
import { unappliedLendBorrowAdjustment } from './accountSummary.ts';
const adjAccounts = [{ id: 'sbi', isActive: true, openingBalanceDate: '2026-09-01' }];
assert.deepEqual(unappliedLendBorrowAdjustment(
  [{ id: 'l1', direction: 'lend', person_name: 'Friend', principal: 2100, entry_date: '2026-08-20', account_id: 'sbi', created_at: '2026-12-28T15:00:00Z' }],
  [], adjAccounts,
), { adjustment: -2100, withFriends: 2100, borrowedCash: 0 });
assert.equal(29237 + (-2100), 27137);
// Normal lend on/after opening already deducted: no double subtract.
assert.equal(unappliedLendBorrowAdjustment(
  [{ id: 'l2', direction: 'lend', person_name: 'Friend', principal: 2100, entry_date: '2026-12-28', account_id: 'sbi', created_at: '2026-12-28T15:00:00Z' }],
  [], adjAccounts,
).adjustment, 0);
// Lend entered before a later current-balance reset is already
// inside the reset amount: no adjustment.
assert.equal(unappliedLendBorrowAdjustment(
  [{ id: 'l3', direction: 'lend', person_name: 'Friend', principal: 2100, entry_date: '2026-12-20', account_id: 'sbi', created_at: '2026-12-20T10:00:00Z' }],
  [], [{ id: 'sbi', isActive: true, openingBalanceDate: '2026-12-28' }],
).adjustment, 0);
