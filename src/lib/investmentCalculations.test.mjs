import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calculateInvestmentAssetEventRealizedProfitLoss,
  calculateInvestmentAssetMetrics,
  calculateInvestmentAssetPeriodMetrics,
} from './investmentCalculations.ts';

const investment = { type: 'Stocks', invested: 0, current: 0 };
const details = { investment_id: 'investment-1', user_id: 'user-1', unit_label: 'shares', purity: null, is_legacy_tracking: false };
const event = (id, event_type, date, quantity, unit_price, extra = {}) => ({
  id,
  investment_id: 'investment-1',
  user_id: 'user-1',
  event_type,
  date,
  quantity,
  unit_price,
  total_value: null,
  fees: 0,
  taxes: 0,
  annual_interest_rate: null,
  compounding_frequency: null,
  maturity_date: null,
  notes: null,
  ...extra,
});

test('weighted-average sale splits realized and unrealized returns including charges', () => {
  const events = [
    event('1', 'purchase', '2025-01-01', 10, 100, { fees: 10, taxes: 5 }),
    event('2', 'purchase', '2025-02-01', 10, 200, { fees: 10, taxes: 5 }),
    event('3', 'sale', '2025-03-01', 5, 250, { fees: 20, taxes: 5 }),
    event('4', 'valuation', '2025-03-02', null, 220),
  ];

  assert.deepEqual(calculateInvestmentAssetMetrics(investment, details, events), {
    invested: 2272.5,
    currentValue: 3300,
    remainingQuantity: 15,
    realizedProfitLoss: 467.5,
    unrealizedProfitLoss: 1027.5,
    totalProfitLoss: 1495,
    totalAcquisitionCost: 3030,
    returnPercentage: 1495 / 3030 * 100,
    valuationDate: '2025-03-02',
    currentUnitPrice: 220,
  });
  assert.equal(calculateInvestmentAssetEventRealizedProfitLoss(investment, details, events, '3'), 467.5);
});

test('rejects selling more units than are held', () => {
  assert.throws(() => calculateInvestmentAssetMetrics(investment, details, [
    event('1', 'purchase', '2025-01-01', 1, 100),
    event('2', 'sale', '2025-01-02', 2, 110),
  ]), /exceeds the available holding/);
});

test('projects fixed-deposit maturity value with configured quarterly compounding', () => {
  const fdInvestment = { ...investment, type: 'FD' };
  const events = [
    event('fd-1', 'purchase', '2024-01-01', 10000, 1, {
      annual_interest_rate: 12,
      compounding_frequency: 'quarterly',
      maturity_date: '2025-01-01',
    }),
  ];
  const metrics = calculateInvestmentAssetMetrics(fdInvestment, details, events, '2025-01-01');

  assert.equal(metrics.currentValue, 11255.09);
  assert.equal(metrics.invested, 10000);
  assert.equal(metrics.totalAcquisitionCost, 10000);
  assert.ok(Math.abs(metrics.unrealizedProfitLoss - 1255.09) < 0.01);
});

test('calculates simple FD interest for interest paid at maturity', () => {
  const metrics = calculateInvestmentAssetMetrics({ ...investment, type: 'FD' }, details, [
    event('fd-simple', 'purchase', '2024-01-01', 10000, 1, {
      annual_interest_rate: 12,
      compounding_frequency: 'at_maturity',
      maturity_date: '2025-01-01',
    }),
  ], '2025-01-01');

  assert.equal(metrics.currentValue, 11200);
});

test('allocates a partial FD withdrawal proportionally across purchase tranches', () => {
  const fdInvestment = { ...investment, type: 'FD' };
  const purchases = [
    event('fd-1', 'purchase', '2024-01-01', 10000, 1, {
      annual_interest_rate: 12,
      compounding_frequency: 'quarterly',
      maturity_date: '2025-01-01',
    }),
    event('fd-2', 'purchase', '2024-07-01', 10000, 1, {
      annual_interest_rate: 8,
      compounding_frequency: 'monthly',
      maturity_date: '2025-07-01',
    }),
  ];
  const beforeSale = calculateInvestmentAssetMetrics(fdInvestment, details, purchases, '2024-12-31');
  const afterSale = calculateInvestmentAssetMetrics(fdInvestment, details, [
    ...purchases,
    event('fd-sale', 'sale', '2024-12-31', 5000, 1.05, { fees: 10, taxes: 5 }),
  ], '2024-12-31');

  assert.equal(afterSale.remainingQuantity, 15000);
  assert.equal(afterSale.invested, 15000);
  assert.equal(afterSale.realizedProfitLoss, 235);
  assert.ok(Math.abs(afterSale.currentValue - beforeSale.currentValue * 0.75) < 0.01);
});

test('uses the last manual market valuation and preserves history dates', () => {
  const metrics = calculateInvestmentAssetMetrics(investment, details, [
    event('1', 'purchase', '2025-01-01', 2, 100),
    event('2', 'valuation', '2025-02-01', null, 135),
  ], '2025-03-01');

  assert.equal(metrics.currentValue, 270);
  assert.equal(metrics.valuationDate, '2025-02-01');
});

test('calculates detailed-investment changes and profit/loss between month ends', () => {
  const events = [
    event('1', 'purchase', '2025-01-01', 10, 100, { fees: 10, taxes: 5 }),
    event('2', 'valuation', '2025-01-31', null, 120),
    event('3', 'purchase', '2025-02-01', 5, 110, { fees: 1, taxes: 2 }),
    event('4', 'sale', '2025-02-02', 3, 130, { fees: 5, taxes: 2 }),
  ];

  assert.deepEqual(
    calculateInvestmentAssetPeriodMetrics(investment, details, events, '2025-01-31', '2025-02-28'),
    { investedChange: 239.4, profitLoss: 190 },
  );
});
