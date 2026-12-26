import assert from 'node:assert/strict';
import test from 'node:test';
import { computeFieldScrollDelta } from './keyboardVisibility.ts';

// Phone: visual viewport 500px tall with keyboard open (offsetTop 0),
// margins default top 76 / bottom 24 => visible band 76..476.

test('already visible field does not move (no jump)', () => {
  assert.equal(computeFieldScrollDelta({ top: 200, bottom: 244 }, 0, 500), 0);
  assert.equal(computeFieldScrollDelta({ top: 76, bottom: 476 }, 0, 500), 0);
});

test('field hidden behind keyboard scrolls down just enough', () => {
  // Notes field at 560..604, keyboard covers below 476.
  assert.equal(computeFieldScrollDelta({ top: 560, bottom: 604 }, 0, 500), 128);
});

test('field above visible area scrolls up just enough', () => {
  assert.equal(computeFieldScrollDelta({ top: 20, bottom: 64 }, 0, 500), -56);
});

test('visual viewport offset (iOS keyboard shift) is respected', () => {
  // Visual viewport shifted down 120px: band 196..596.
  assert.equal(computeFieldScrollDelta({ top: 300, bottom: 344 }, 120, 500), 0);
  assert.equal(computeFieldScrollDelta({ top: 620, bottom: 664 }, 120, 500), 68);
});

test('tall textarea aligns its top instead of hiding it', () => {
  assert.equal(computeFieldScrollDelta({ top: 100, bottom: 900 }, 0, 500), 24);
  assert.equal(computeFieldScrollDelta({ top: 50, bottom: 650 }, 0, 500), -26);
});
