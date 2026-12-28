import assert from 'node:assert/strict';
import { reminderDirection, summarizeReminderMoney, summarizeStillToPay } from './reminderRepeat.ts';

// Screenshot case: "Receive from Siddarth" ₹6,340 overdue is money
// coming in. It must not be inside Still to pay ₹43,280; To pay is
// only the ₹36,940 upcoming bills, To receive is ₹6,340.
const notes = [
  { title: 'Receive from Siddarth', category: 'Other', amount: 6340, due_date: '2026-12-20', is_completed: false },
  { title: 'Rent', category: 'Bills', amount: 11500, due_date: '2027-01-01', is_completed: false },
  { title: 'EMI', category: 'EMI', amount: 25440, due_date: '2026-12-30', is_completed: false },
  { title: 'Old bill', category: 'Bills', amount: 999, due_date: '2026-12-01', is_completed: true },
];
const money = summarizeReminderMoney(notes, '2026-12-28');
assert.deepEqual(money.toReceive, {
  total: 6340, nowAmount: 6340, nowCount: 1, futureAmount: 0, futureCount: 0,
  overdueAmount: 6340, overdueCount: 1,
  upcomingAmount: 0, upcomingCount: 0, thisMonthAmount: 6340, thisMonthCount: 1,
});
assert.deepEqual(money.toPay, {
  total: 36940, nowAmount: 25440, nowCount: 1, futureAmount: 11500, futureCount: 1,
  overdueAmount: 0, overdueCount: 0,
  upcomingAmount: 36940, upcomingCount: 2, thisMonthAmount: 25440, thisMonthCount: 1,
});
assert.equal(summarizeStillToPay(notes, '2026-12-28').total, 36940);

// Explicit category and income wording are receive; bills stay pay.
assert.equal(reminderDirection({ title: 'Friend', category: 'To receive' }), 'receive');
assert.equal(reminderDirection({ title: 'Salary credit' }), 'receive');
assert.equal(reminderDirection({ title: 'Rent', category: 'Bills' }), 'pay');
assert.equal(reminderDirection({ title: 'Nippon MF SIP', category: 'Investment' }), 'pay');

console.log('reminderRepeat tests passed');

// Overdue from last month counts in now, not future, no double count.
const mixed = summarizeReminderMoney([
  { title: 'Old EMI', amount: 1000, due_date: '2026-11-15', is_completed: false },
  { title: 'Dec EMI', amount: 2000, due_date: '2026-12-30', is_completed: false },
  { title: 'Jan EMI', amount: 4000, due_date: '2027-01-15', is_completed: false },
], '2026-12-28');
assert.equal(mixed.toPay.nowAmount, 3000);
assert.equal(mixed.toPay.futureAmount, 4000);
assert.equal(mixed.toPay.total, 7000);

// Filter totals: hero summarises the filtered set only.
const overdueOnly = summarizeReminderMoney(notes.filter((n) => !n.is_completed && n.due_date < '2026-12-28'), '2026-12-28');
assert.equal(overdueOnly.toReceive.nowAmount, 6340);
assert.equal(overdueOnly.toPay.nowAmount, 0);
const upcomingOnly = summarizeReminderMoney(notes.filter((n) => !n.is_completed && n.due_date >= '2026-12-28'), '2026-12-28');
assert.equal(upcomingOnly.toPay.nowAmount, 25440); // Dec EMI big
assert.equal(upcomingOnly.toPay.futureAmount, 11500); // Jan rent small
assert.equal(upcomingOnly.toReceive.total, 0);
// Completed filter includes completed only when asked.
assert.equal(summarizeReminderMoney(notes, '2026-12-28').toPay.total, 36940);
const completed = summarizeReminderMoney(notes.filter((n) => n.is_completed), '2026-12-28', { includeCompleted: true });
assert.equal(completed.toPay.total, 999);
console.log('reminder filter-total tests passed');
