'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const test = require('node:test');
const { fcmStart, fcmHttpV1Start, apnsVoipStart } = require('./wake');

const vectors = JSON.parse(
  readFileSync(process.env.COMPANION_VECTORS || join(__dirname, 'vectors.json')),
);
const { hello, start, wake, end, now_ms: now } = vectors;
const snapshot = Object.freeze({
  hello,
  start,
  state: 'ringing',
  remaining_ms: start.expires_at_ms - now,
});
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

test('HTTP v1 targets only the lab APK and has no notification or address', () => {
  const request = fcmHttpV1Start(snapshot, registration, now);
  const admin = fcmStart(snapshot, registration, now);
  assert.deepEqual(request, {
    tokenRef: admin.tokenRef,
    message: {
      android: {
        priority: 'high',
        ttl: '0s',
        restricted_package_name: 'io.homeassistant.companion.android.debug',
      },
      data: admin.message.data,
    },
  });
  assert.throws(() =>
    fcmHttpV1Start(snapshot, { ...registration, fcmTokenRef: 'not-enrolled' }, now),
  );
});

for (const build of [fcmStart, fcmHttpV1Start, apnsVoipStart]) {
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

  test(build.name + ' preserves a valid 90s call with a 1.3s clock offset', () => {
    const expires_at_ms = now + 91_300;
    const packet = build(
      { ...snapshot, start: { ...start, expires_at_ms }, remaining_ms: 90_000 },
      registration,
      now,
    );
    const data = packet.body ?? packet.message.data;
    assert.equal(Number(data.expires_at_ms), expires_at_ms);
    assert.equal(Object.hasOwn(data, 'remaining_ms'), false);
  });

  test(build.name + ' requires a bounded lifetime at the call owner', () => {
    for (const remaining_ms of [undefined, 0, -1, 90_001, 1.5, '90000', NaN]) {
      assert.throws(() =>
        build({ ...snapshot, remaining_ms }, registration, now),
      );
    }
    build({ ...snapshot, remaining_ms: 1 }, registration, now);
  });

  test(build.name + ' rejects late and malformed absolute deadlines', () => {
    for (const expires_at_ms of [
      now, now - 1, Number.MAX_SAFE_INTEGER + 1, now + 1.5,
      '1800000025000', Infinity, null,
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
      { ...start, type: 'notification' },
      { ...start, kind: 'end' },
      { ...start, invitation_id: 'not-an-identifier' },
    ];
    for (const field of [
      'caller', 'host', 'url', 'webhook_id', 'token', 'account', 'sdp',
      'binding_id', 'remaining_ms', 'voipTokenRef', 'fcmTokenRef',
    ]) {
      invalid.push({ ...start, [field]: 'private' });
    }
    for (const value of invalid) {
      assert.throws(() => build({ ...snapshot, start: value }, registration, now));
    }
  });
}
