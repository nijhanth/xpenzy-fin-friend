import test from 'node:test';
import assert from 'node:assert/strict';
import { hasExtraAccess } from './planUsageAccess.ts';

// Free plan rows as seeded (20261224210000): 3 accounts, 5 recurring,
// 50,000 AI tokens, No ads not included.
const freeAccounts = { is_enabled: true, is_included: true, counting_method: 'active', record_limit: 3, monthly_limit: null, is_unlimited: false };
const freeAi = { is_enabled: true, is_included: true, counting_method: 'monthly', monthly_limit: 50000, record_limit: null, is_unlimited: false };
const freeNoAds = { is_enabled: false, is_included: false, counting_method: 'none', monthly_limit: null, record_limit: null, is_unlimited: false };
const ownerOverride = { is_enabled: true, monthly_limit: null, record_limit: null, is_unlimited: true };

test('owner on Free record: unlimited override is extra access', () => {
  assert.equal(hasExtraAccess(freeAccounts, ownerOverride), true);
  assert.equal(hasExtraAccess(freeAi, ownerOverride), true);
});

test('owner No ads on Free record: extra access', () => {
  assert.equal(hasExtraAccess(freeNoAds, ownerOverride), true);
});

test('normal Free user: no override, no extra access', () => {
  assert.equal(hasExtraAccess(freeAccounts, undefined), false);
  assert.equal(hasExtraAccess(freeNoAds, undefined), false);
});

test('Premium unlimited plan row: not extra, plain Unlimited label', () => {
  const premiumAccounts = { ...freeAccounts, record_limit: null, is_unlimited: true };
  assert.equal(hasExtraAccess(premiumAccounts, ownerOverride), false);
  assert.equal(hasExtraAccess(premiumAccounts, undefined), false);
});

test('grandfathered higher limit is extra; equal/lower cap is not', () => {
  assert.equal(hasExtraAccess(freeAccounts, { is_enabled: true, record_limit: 6, is_unlimited: false }), true);
  assert.equal(hasExtraAccess(freeAccounts, { is_enabled: true, record_limit: 3, is_unlimited: false }), false);
  assert.equal(hasExtraAccess(freeAi, { is_enabled: true, monthly_limit: 80000, is_unlimited: false }), true);
});

test('included counting-none feature: no extra label', () => {
  const expense = { is_enabled: true, is_included: true, counting_method: 'none', monthly_limit: null, record_limit: null, is_unlimited: true };
  assert.equal(hasExtraAccess(expense, ownerOverride), false);
});
