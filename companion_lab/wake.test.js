'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const test = require('node:test');
const { fcmStart, apnsVoipStart } = require('./wake');

const vectors = JSON.parse(
  readFileSync(process.env.COMPANION_VECTORS || join(__dirname, 'vectors.json')),
);
const { hello, start, wake, end, now_ms: now } = vectors;
const snapshot = Object.freeze({ hello, start, state: 'ringing' });
const registration = Object.freeze({
  binding_id: hello.binding_id,
  bundleId: 'org.example.Companion',
  fcmTokenRef: 'lab:fcm:phone',
  notificationTokenRef: 'lab:apns:phone',
  voipTokenRef: 'lab:voip:phone',
});

test('FCM uses data only, high priority and immediate delivery', () => {
  assert.deepEqual(fcmStart(snapshot, registration, now), {
    tokenRef: 'lab:fcm:phone',
    message: {
      android: { priority: 'high', ttl: 0 },
      data: {
        ...wake,
        version: String(wake.version),
        expires_at_ms: String(wake.expires_at_ms),
      },
    },
  });
});

test('APNs uses the PushKit token, VoIP topic and no storage', () => {
  assert.deepEqual(apnsVoipStart(snapshot, registration, now), {
    tokenRef: 'lab:voip:phone',
    headers: {
      'apns-topic': 'org.example.Companion.voip',
      'apns-push-type': 'voip',
      'apns-priority': '10',
      'apns-expiration': '0',
    },
    body: { aps: {}, ...wake },
  });
});

test('ordinary tokens and untrusted topics cannot substitute for PushKit', () => {
  for (const change of [
    { voipTokenRef: undefined },
    { voipTokenRef: registration.notificationTokenRef },
    { voipTokenRef: registration.fcmTokenRef },
    { notificationTokenRef: registration.voipTokenRef },
    { fcmTokenRef: registration.voipTokenRef },
    { bundleId: 'org.example.Companion\r\nUnexpected' },
    { bundleId: 'org.example.Companion.voip' },
  ]) {
    assert.throws(() =>
      apnsVoipStart(snapshot, { ...registration, ...change }, now),
    );
  }
  assert.throws(() =>
    fcmStart(snapshot, { ...registration, fcmTokenRef: undefined }, now),
  );
});

for (const build of [fcmStart, apnsVoipStart]) {
  test(build.name + ' requires current HA authorization and capability', () => {
    for (const change of [
      { version: 2 },
      { type: 'notification' },
      { capabilities: ['notify'] },
      { binding_id: start.invitation_id },
      { binding_id: null },
    ]) {
      assert.throws(() =>
        build({ ...snapshot, hello: { ...hello, ...change } }, registration, now),
      );
    }
    for (const state of ['connecting', 'active', 'ended', undefined]) {
      assert.throws(() => build({ ...snapshot, state }, registration, now));
    }
  });

  test(build.name + ' rejects late, malformed and excessive deadlines', () => {
    for (const expires_at_ms of [
      now, now - 1, now + 90_001, now + 1.5, '1800000025000', Infinity, null,
    ]) {
      assert.throws(() =>
        build({ ...snapshot, start: { ...start, expires_at_ms } }, registration, now),
      );
    }
    assert.throws(() => build(snapshot, registration, NaN));
    build(snapshot, registration, start.expires_at_ms - 1);
    build(snapshot, registration, start.expires_at_ms - 90_000);
  });

  test(build.name + ' refuses ends, ordinary messages and identity data', () => {
    const invalid = [
      end,
      { type: 'notification', message: 'Hello' },
      { ...start, kind: 'end' },
      { ...start, invitation_id: 'not-an-identifier' },
    ];
    for (const field of [
      'caller', 'url', 'webhook_id', 'token', 'account', 'sdp', 'binding_id',
    ]) {
      invalid.push({ ...start, [field]: 'private' });
    }
    for (const value of invalid) {
      assert.throws(() => build({ ...snapshot, start: value }, registration, now));
    }
  });
}
