import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCompletedHistory } from './completedReminderHistory.ts';

const netflixNote = {
  id: 'n1', title: 'Netflix', amount: 200, due_date: '2027-01-24',
  category: 'Subscription', priority: 'medium', is_completed: false,
  recurring_rule_id: 'r1',
};
const netflixRule = { id: 'r1', lastRunDate: '2026-12-24', nextDate: '2027-01-24', amount: 200 };

test('Netflix Dec paid, Jan showing -> Dec in Completed history', () => {
  const out = buildCompletedHistory([netflixNote], [netflixRule], [], '2026-12-26');
  assert.equal(out.length, 1);
  assert.equal(out[0].paidDate, '2026-12-24');
  assert.equal(out[0].nextDueDate, '2027-01-24');
  assert.equal(out[0].amount, 200);
});

test('Jan closed by mistake, Feb showing -> Dec still completed', () => {
  const out = buildCompletedHistory(
    [{ ...netflixNote, due_date: '2027-02-24' }],
    [{ ...netflixRule, nextDate: '2027-02-24' }], [], '2026-12-26');
  assert.equal(out.length, 1);
  assert.equal(out[0].paidDate, '2026-12-24');
});

test('linked Dec expense does not duplicate the auto entry', () => {
  const out = buildCompletedHistory([netflixNote], [netflixRule],
    [{ noteId: 'n1', date: '2026-12-24', amount: 200 }], '2026-12-26');
  assert.equal(out.length, 1);
});

test('new rule, nothing run yet -> no history', () => {
  const out = buildCompletedHistory([netflixNote],
    [{ id: 'r1', lastRunDate: null, nextDate: '2027-01-24', amount: 200 }], [], '2026-12-26');
  assert.equal(out.length, 0);
});

test('monthly manual: linked past months show, current month does not', () => {
  const sip = {
    id: 'n2', title: 'SIP', amount: 5000, due_date: '2027-01-05',
    category: 'Investment', priority: 'high', is_completed: false, repeat_monthly: true,
  };
  const out = buildCompletedHistory([sip], [], [
    { noteId: 'n2', date: '2026-11-05', amount: 5000 },
    { noteId: 'n2', date: '2026-12-05', amount: 5000 },
    { noteId: 'n2', date: '2027-01-05', amount: 5000 },
  ], '2026-12-26');
  assert.deepEqual(out.map((e) => e.paidDate), ['2026-12-05', '2026-11-05']);
});

test('real completed one-time reminder is not duplicated', () => {
  const done = { ...netflixNote, is_completed: true, recurring_rule_id: null, repeat_monthly: true };
  const out = buildCompletedHistory([done], [],
    [{ noteId: 'n1', date: '2026-12-24', amount: 200 }], '2026-12-26');
  assert.equal(out.length, 0);
});
