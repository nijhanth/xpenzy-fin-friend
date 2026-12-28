import test from 'node:test';
import assert from 'node:assert/strict';
import { duplicateBudgetKey, withMergedDuplicateDisplay } from './budgetTotals.ts';

const base = { period: 'monthly', year: 2026, month: 11, linked_type: 'expenses' };

test('old Groceries duplicates new Food & Groceries > Groceries', () => {
  assert.equal(
    duplicateBudgetKey({ ...base, category: 'Groceries' }),
    duplicateBudgetKey({ ...base, category: 'Food & Groceries › Groceries' }),
  );
});

test('old Food duplicates new Groceries budget', () => {
  assert.equal(
    duplicateBudgetKey({ ...base, category: 'Food' }),
    duplicateBudgetKey({ ...base, category: 'Food & Groceries › Groceries' }),
  );
});

test('different subcategory is not duplicate', () => {
  assert.notEqual(
    duplicateBudgetKey({ ...base, category: 'Groceries' }),
    duplicateBudgetKey({ ...base, category: 'Food & Groceries › Restaurant' }),
  );
});


test('duplicate Groceries cards share merged spent/total after expense save and delete', () => {
  const rows = [
    { ...base, id: 'old', category: 'Groceries', limit_amount: 4000, spent: 4839,
      matchedEntries: [{ id: 'expense:old', amount: 4839 }] },
    { ...base, id: 'new', category: 'Food & Groceries › Groceries', limit_amount: 4300, spent: 4919,
      matchedEntries: [{ id: 'expense:old', amount: 4839 }, { id: 'expense:dinner', amount: 80 }] },
  ];
  const shown = withMergedDuplicateDisplay(rows);
  assert.deepEqual(shown.map((row) => row.displaySpent), [4919, 4919]);
  assert.deepEqual(shown.map((row) => row.displayLimit), [8300, 8300]);
  assert.deepEqual(shown.map((row) => row.duplicateCount), [2, 2]);
  // Dinner deleted: both cards refresh down together, never one stale.
  const afterDelete = withMergedDuplicateDisplay(rows.map((row) => ({
    ...row,
    spent: 4839,
    matchedEntries: row.matchedEntries.filter((entry) => entry.id !== 'expense:dinner'),
  })));
  assert.deepEqual(afterDelete.map((row) => row.displaySpent), [4839, 4839]);
});
