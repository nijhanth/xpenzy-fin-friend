import test from 'node:test';
import assert from 'node:assert/strict';
import { bringBackDateForRule, nextRecurringDate, previousRecurringDate } from './recurringExpenses.ts';

const netflix = { frequency:'monthly', anchorDay:24, anchorMonth:12, startDate:'2026-12-24', lastRunDate:'2026-12-24', isActive:true };

test('Netflix: Jan closed by mistake, Feb showing -> bring back Jan', () => {
  assert.equal(bringBackDateForRule({ ...netflix, nextDate:'2027-02-24' }), '2027-01-24');
});
test('Netflix normal: Jan next after Dec paid -> no bring back (no duplicate)', () => {
  assert.equal(bringBackDateForRule({ ...netflix, nextDate:'2027-01-24' }), null);
});
test('closed twice: Mar showing -> Feb first, then Jan', () => {
  assert.equal(bringBackDateForRule({ ...netflix, nextDate:'2027-03-24' }), '2027-02-24');
});
test('new rule first date -> nothing before start', () => {
  assert.equal(bringBackDateForRule({ ...netflix, lastRunDate:null, nextDate:'2026-12-24' }), null);
});
test('previous is inverse of next, anchor clamp kept', () => {
  assert.equal(previousRecurringDate('2027-02-28','monthly',31), '2027-01-31');
  assert.equal(nextRecurringDate(previousRecurringDate('2027-02-24','monthly',24),'monthly',24), '2027-02-24');
  assert.equal(previousRecurringDate('2027-01-05','weekly'), '2026-12-29');
  assert.equal(previousRecurringDate('2027-06-01','yearly',1,6), '2026-06-01');
});
test('paused rule -> no bring back', () => {
  assert.equal(bringBackDateForRule({ ...netflix, isActive:false, nextDate:'2027-02-24' }), null);
});
