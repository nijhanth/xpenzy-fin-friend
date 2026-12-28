import assert from 'node:assert/strict';
import { budgetExtraWarning } from './accountSummary.ts';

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
console.log('accountSummary tests passed');
