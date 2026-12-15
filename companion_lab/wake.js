'use strict';

// This fixture simulator accepts synthetic token references only. The caller
// supplies the trusted registration and a fresh snapshot from the call owner.
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const startKeys = ['expires_at_ms', 'invitation_id', 'kind', 'type'];
const maxRingMs = 90_000;

function wakeFor({ hello, start, state, remaining_ms }, registration, nowMs) {
  if (
    hello?.type !== 'hello' ||
    hello.version !== 1 ||
    !Array.isArray(hello.capabilities) ||
    !hello.capabilities.includes('calls.audio') ||
    typeof hello.binding_id !== 'string' ||
    !uuid.test(hello.binding_id) ||
    hello.binding_id !== registration.binding_id
  ) {
    throw new Error('Unbound call registration');
  }

  if (
    state !== 'ringing' ||
    // The owner measures remaining time on its own monotonic clock. The
    // relay's wall clock may be behind, e.g. by 1.3s for a 90s invitation.
    !Number.isSafeInteger(remaining_ms) ||
    remaining_ms <= 0 ||
    remaining_ms > maxRingMs ||
    start?.type !== 'call' ||
    start.kind !== 'start' ||
    Object.keys(start).sort().join(',') !== startKeys.join(',') ||
    typeof start.invitation_id !== 'string' ||
    !uuid.test(start.invitation_id) ||
    !Number.isSafeInteger(nowMs) ||
    nowMs < 0 ||
    !Number.isSafeInteger(start.expires_at_ms) ||
    start.expires_at_ms <= nowMs
  ) {
    throw new Error('Expected a current audio call start');
  }

  // Never forward the original message or a nested notification dictionary.
  return {
    type: 'call',
    kind: 'start',
    invitation_id: start.invitation_id,
    expires_at_ms: start.expires_at_ms,
    binding_id: hello.binding_id,
    version: 1,
  };
}

function fcmStart(snapshot, registration, nowMs) {
  const wake = wakeFor(snapshot, registration, nowMs);
  const { fcmTokenRef } = registration;
  if (typeof fcmTokenRef !== 'string' || !/^lab:fcm:[a-z0-9-]+$/.test(fcmTokenRef)) {
    throw new Error('Expected a lab FCM registration');
  }
  return {
    tokenRef: fcmTokenRef,
    // Firebase Admin SDK for Node uses milliseconds. All data values are strings.
    message: {
      android: { priority: 'high', ttl: 0 },
      data: Object.fromEntries(
        Object.entries(wake).map(([key, value]) => [key, String(value)]),
      ),
    },
  };
}

// The credentialed sender resolves the reference just before transmission.
// Only the debug application may receive a message from this experiment.
function fcmHttpV1Start(snapshot, registration, nowMs) {
  const request = fcmStart(snapshot, registration, nowMs);
  // HTTP v1 expresses a duration in seconds. The Admin SDK takes milliseconds.
  request.message.android.ttl = '0s';
  request.message.android.restricted_package_name =
    'io.homeassistant.companion.android.debug';
  return request;
}

function apnsVoipStart(snapshot, registration, nowMs) {
  const wake = wakeFor(snapshot, registration, nowMs);
  const { voipTokenRef, notificationTokenRef, fcmTokenRef, bundleId } = registration;
  if (
    typeof voipTokenRef !== 'string' ||
    !/^lab:voip:[a-z0-9-]+$/.test(voipTokenRef) ||
    voipTokenRef === notificationTokenRef ||
    voipTokenRef === fcmTokenRef ||
    typeof bundleId !== 'string' ||
    !/^org\.example\.[A-Za-z0-9-]+$/.test(bundleId)
  ) {
    throw new Error('Expected a separate lab PushKit registration');
  }
  return {
    tokenRef: voipTokenRef,
    headers: {
      'apns-topic': bundleId + '.voip',
      'apns-push-type': 'voip',
      'apns-priority': '10',
      'apns-expiration': '0',
    },
    body: { aps: {}, ...wake },
  };
}

module.exports = { fcmStart, fcmHttpV1Start, apnsVoipStart };
