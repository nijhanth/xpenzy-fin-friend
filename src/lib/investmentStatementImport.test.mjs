import assert from 'node:assert/strict';
import test from 'node:test';
import { parseMutualFundSummary } from './investmentStatementImport.ts';

test('excludes the Groww total row from holdings while retaining summary totals', () => {
  const summary = parseMutualFundSummary([
    ['Scheme Name', 'Units', 'Invested Value', 'Current Value'],
    ['Example Equity Fund', '10', '1000', '1100'],
    ['TOTAL INVESTMENTS', '1000', '1100', ''],
    ['HOLDINGS AS ON 2026-12-13'],
  ]);

  assert.deepEqual(summary.holdings.map(({ name, units, invested, current }) => ({ name, units, invested, current })), [
    { name: 'Example Equity Fund', units: 10, invested: 1000, current: 1100 },
  ]);
  assert.equal(summary.summaryInvested, 1000);
  assert.equal(summary.summaryCurrent, 1100);
  assert.equal(summary.asOfDate, '2026-12-13');
});

test('uses holding totals when a Groww workbook has no summary row', () => {
  const summary = parseMutualFundSummary([
    ['Scheme Name', 'Units', 'Invested Value', 'Current Value'],
    ['Example Equity Fund', '10', '1000', '1100'],
  ]);

  assert.equal(summary.summaryInvested, 1000);
  assert.equal(summary.summaryCurrent, 1100);
});
