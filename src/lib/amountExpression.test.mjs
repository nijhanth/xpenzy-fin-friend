import assert from 'node:assert/strict';
import test from 'node:test';
import {
  evaluateAmountExpression,
  evaluateAmountExpressionPartial,
  isAmountExpression,
  formatAmountResult,
  decimalsForStep,
} from './amountExpression.ts';

test('basic arithmetic with precedence', () => {
  assert.equal(evaluateAmountExpression('500+250+100'), 850);
  assert.equal(evaluateAmountExpression('2+3*4'), 14);
  assert.equal(evaluateAmountExpression('(2+3)*4'), 20);
  assert.equal(evaluateAmountExpression('1000-250*2'), 500);
  assert.equal(evaluateAmountExpression('900/3'), 300);
  assert.equal(evaluateAmountExpression('10.5+2.25'), 12.75);
});

test('symbols, commas, rupee, unary, implicit multiply', () => {
  assert.equal(evaluateAmountExpression('₹1,000+500'), 1500);
  assert.equal(evaluateAmountExpression('6×7'), 42);
  assert.equal(evaluateAmountExpression('84÷2'), 42);
  assert.equal(evaluateAmountExpression('-50+200'), 150);
  assert.equal(evaluateAmountExpression('2(3+4)'), 14);
  assert.equal(evaluateAmountExpression('(2+1)(3+1)'), 12);
});

test('percent', () => {
  assert.equal(evaluateAmountExpression('50%'), 0.5);
  assert.equal(evaluateAmountExpression('1000+10%'), 1100);
  assert.equal(evaluateAmountExpression('1000-10%'), 900);
  assert.equal(evaluateAmountExpression('200*10%'), 20);
});

test('invalid input returns null, never throws', () => {
  for (const bad of ['', 'abc', '1/0', '5++', '(2+3', '2..3', '1;alert(1)', 'process.exit()', '5+', '()', '%']) {
    assert.equal(evaluateAmountExpression(bad), null, bad);
  }
});

test('partial evaluation while typing', () => {
  assert.equal(evaluateAmountExpressionPartial('500+'), 500);
  assert.equal(evaluateAmountExpressionPartial('(500+250'), 750);
  assert.equal(evaluateAmountExpressionPartial('500+250'), 750);
  assert.equal(evaluateAmountExpressionPartial('abc'), null);
});

test('expression detection', () => {
  assert.equal(isAmountExpression('500'), false);
  assert.equal(isAmountExpression('-500.25'), false);
  assert.equal(isAmountExpression(''), false);
  assert.equal(isAmountExpression('500+250'), true);
  assert.equal(isAmountExpression('1000-10%'), true);
});

test('formatting and step decimals', () => {
  assert.equal(formatAmountResult(0.1 + 0.2, 2), '0.3');
  assert.equal(formatAmountResult(100 / 3, 2), '33.33');
  assert.equal(formatAmountResult(-0.001, 2), '0');
  assert.equal(decimalsForStep(undefined), 2);
  assert.equal(decimalsForStep('0.01'), 2);
  assert.equal(decimalsForStep('0.001'), 3);
  assert.equal(decimalsForStep('1'), 0);
  assert.equal(decimalsForStep('any'), 8);
});
