import assert from 'node:assert/strict';
import test from 'node:test';
import {
  APP_UPDATE_NOTIFICATION_URL,
  appUpdateNotificationKey,
  istHourNow,
  shouldNotifyAppUpdate,
} from './appUpdateNotification.ts';

const gate = {
  permission: 'granted',
  quietHours: true,
  istHour: 10,
  notifiedKey: null,
  key: appUpdateNotificationKey('build-a'),
};

test('tap target opens Settings App updates section', () => {
  assert.equal(APP_UPDATE_NOTIFICATION_URL, '/app?screen=settings&section=app-updates');
});

test('only when permission already granted (never requests it)', () => {
  assert.equal(shouldNotifyAppUpdate(gate), true);
  assert.equal(shouldNotifyAppUpdate({ ...gate, permission: 'default' }), false);
  assert.equal(shouldNotifyAppUpdate({ ...gate, permission: 'denied' }), false);
});

test('once per waiting update; next build notifies again', () => {
  assert.equal(shouldNotifyAppUpdate({ ...gate, notifiedKey: gate.key }), false);
  const nextKey = appUpdateNotificationKey('build-b');
  assert.notEqual(nextKey, gate.key);
  assert.equal(shouldNotifyAppUpdate({ ...gate, notifiedKey: gate.key, key: nextKey }), true);
});

test('quiet hours 10pm-7am IST defer, daytime sends', () => {
  for (const istHour of [22, 23, 0, 6]) {
    assert.equal(shouldNotifyAppUpdate({ ...gate, istHour }), false, `hour ${istHour}`);
  }
  for (const istHour of [7, 12, 21]) {
    assert.equal(shouldNotifyAppUpdate({ ...gate, istHour }), true, `hour ${istHour}`);
  }
  assert.equal(shouldNotifyAppUpdate({ ...gate, quietHours: false, istHour: 23 }), true);
});

test('IST hour conversion (UTC+5:30)', () => {
  // 02:10 UTC = 07:40 IST.
  assert.equal(istHourNow(new Date('2026-12-25T02:10:00Z')), 7);
  // 18:00 UTC = 23:30 IST.
  assert.equal(istHourNow(new Date('2026-12-25T18:00:00Z')), 23);
});
