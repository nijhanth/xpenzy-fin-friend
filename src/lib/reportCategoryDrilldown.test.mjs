import test from 'node:test';
import assert from 'node:assert/strict';
import { allocatePercentages, groupReportExpenses, groupedOtherReportExpenses } from './reportCategoryDrilldown.ts';

const expense = (id, main, amount, date) => ({ id, main, amount, date });

test('Other & Emergency drilldown lists exact entries, newest first, total reconciles', () => {
  const expenses = [
    expense('a', 'Other & Emergency', 1000, '2026-12-02'),
    expense('b', 'Food & Groceries', 500, '2026-12-20'),
    expense('c', 'Other & Emergency', 4117, '2026-12-18'),
    expense('d', 'Other & Emergency', 0, '2026-12-01'),
    expense('e', 'Other & Emergency', 0, '2026-12-03'),
    expense('f', 'Other & Emergency', 0, '2026-12-04'),
    expense('g', 'Other & Emergency', 0, '2026-12-05'),
  ];
  const groups = groupReportExpenses(expenses, (e) => e.main);
  const other = groups.find((g) => g.name === 'Other & Emergency');
  assert.equal(other.value, 5117);
  assert.equal(other.count, 6);
  assert.deepEqual(other.entries.map((e) => e.id), ['c', 'g', 'f', 'e', 'a', 'd']);
  assert.equal(other.entries.reduce((sum, e) => sum + e.amount, 0), other.value);
});

test('donut Other combines every category after top five', () => {
  const expenses = ['A', 'B', 'C', 'D', 'E', 'F', 'G'].map((main, i) =>
    expense(main, main, 700 - i * 100, `2026-12-${String(20 - i).padStart(2, '0')}`));
  const groups = groupReportExpenses(expenses, (e) => e.main);
  const other = groupedOtherReportExpenses(groups, 2800);
  assert.equal(other.name, 'Other categories');
  assert.equal(other.value, 300);
  assert.equal(other.count, 2);
  assert.deepEqual(other.entries.map((e) => e.id), ['F', 'G']);
});


test('chart percentages always add to 100 and one leftover category is not grouped', () => {
  assert.deepEqual(allocatePercentages([1, 1, 1]), [34, 33, 33]);
  assert.equal(allocatePercentages([10500, 6500, 5116.82, 3457, 2205, 1618, 1108, 296, 150]).reduce((a, b) => a + b, 0), 100);
  const six = ['A', 'B', 'C', 'D', 'E', 'F'].map((main, i) =>
    expense(main, main, 600 - i * 100, `2026-12-${String(20 - i).padStart(2, '0')}`));
  assert.equal(groupedOtherReportExpenses(groupReportExpenses(six, (e) => e.main), 2100), null);
});
