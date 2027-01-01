import assert from 'node:assert/strict';
import test from 'node:test';
import { averageMonthlyAdd, portfolioExpectedValue, portfolioPeriodLabel, portfolioPeriodPoints } from './portfolioChart.ts';

const jan1 = new Date(2027, 0, 1);

test('this month default points are weekly with today and month end', () => {
  const points = portfolioPeriodPoints('month', jan1);
  assert.deepEqual(points.map(p => p.label), ['Today', '8', '15', '22', '31']);
  assert.deepEqual(points.map(p => p.dateKey), ['2027-01-01', '2027-01-08', '2027-01-15', '2027-01-22', '2027-01-31']);
  assert.equal(portfolioPeriodLabel('month', jan1), 'Jan 2027');
});

test('3M and 6M cross the year with month labels and today', () => {
  assert.deepEqual(portfolioPeriodPoints('3m', jan1).map(p => p.label), ['Nov', 'Dec', 'Today', 'Jan']);
  assert.deepEqual(portfolioPeriodPoints('3m', jan1).map(p => p.dateKey), ['2026-11-30', '2026-12-31', '2027-01-01', '2027-01-31']);
  assert.deepEqual(portfolioPeriodPoints('6m', jan1).map(p => p.label), ['Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Today', 'Jan']);
  assert.equal(portfolioPeriodLabel('6m', jan1), 'Aug 2026 – Jan 2027');
});

test('this year shows all Jan-Dec labels, current month is today', () => {
  const points = portfolioPeriodPoints('year', jan1);
  assert.deepEqual(points.map(p => p.label), ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']);
  assert.equal(points[0].dateKey, '2027-01-01');
  assert.equal(points[1].dateKey, '2027-02-28');
  assert.equal(points[11].dateKey, '2027-12-31');
});

test('mid-month and month-end today do not duplicate points', () => {
  assert.deepEqual(portfolioPeriodPoints('month', new Date(2026, 11, 15)).map(p => p.label), ['1', '8', 'Today', '22', '31']);
  assert.deepEqual(portfolioPeriodPoints('3m', new Date(2026, 11, 31)).map(p => p.label), ['Oct', 'Nov', 'Today']);
});

test('expected December keeps existing model, short period prorates', () => {
  const base = { today: jan1, actualToday: 91817, actualAtPoint: null, monthlyContribution: 38250 };
  assert.equal(portfolioExpectedValue({ ...base, period: 'year', pointDateKey: '2027-12-31' }), 512567);
  assert.equal(Math.round(portfolioExpectedValue({ ...base, period: 'month', pointDateKey: '2027-01-31' })), 129514);
  assert.equal(portfolioExpectedValue({ ...base, period: '3m', pointDateKey: '2026-12-31', actualAtPoint: 80000 }), 80000);
});

test('expected uses actual savings + investments added average, not income', () => {
  // Dec: savings 7000 + investments 3000, other months no adds yet.
  assert.equal(averageMonthlyAdd([0, 0, 0, 0, 0, 7000 + 3000]), 10000);
  assert.equal(averageMonthlyAdd([10000, 5000, 0]), 7500);
  assert.equal(averageMonthlyAdd([0, 0]), 0);
  assert.equal(averageMonthlyAdd([10000, -2000]), 4000);
  const base = { today: jan1, actualToday: 91817, actualAtPoint: null, monthlyContribution: averageMonthlyAdd([10000]) };
  assert.equal(portfolioExpectedValue({ ...base, period: 'year', pointDateKey: '2027-12-31' }), 91817 + 11 * 10000);
});
