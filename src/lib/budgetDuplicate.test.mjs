import test from 'node:test';
import assert from 'node:assert/strict';
import { duplicateBudgetKey } from './budgetTotals.ts';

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
