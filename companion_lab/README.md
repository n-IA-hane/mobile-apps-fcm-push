# Companion call wake messages

This directory contains a standalone experiment outside the deployed Firebase
functions. Give each builder a call snapshot, a registration reference and
the current time in milliseconds. It returns a request fragment that you
can test offline without credentials. Nothing registers a route or modifies
ordinary notifications.

Run `node --test companion_lab/wake.test.js` from the repository root.
The fixture is a copy of the shared Companion lab v1 vectors. Set
`COMPANION_VECTORS` to an absolute path to test the same file across projects.

The call owner must supply the negotiated hello and a **current** ringing
start for the intended registration, after checking ownership, opt-in and
whether a wake is still needed. The simulator checks shape, capability,
binding equality and both deadlines. Supply `state` and `remaining_ms` from
the same active invitation's current description. The owner must report
1 through 90,000 ms remaining. The relay rejects a stale or unsafe absolute
timestamp and forwards a valid one unchanged. A clock running 1.3 seconds
behind HA can otherwise discard a fresh 90-second invitation. Only the six
wake fields travel to the phone. The simulator cannot authenticate a sender
or establish liveness. A production relay would also need server-side
authorization, secure token rotation and revocation, rate limits and atomic
duplicate suppression. Never expose these functions as an open relay.

* The [FCM Android configuration](https://firebase.google.com/docs/reference/admin/node/firebase-admin.messaging.androidconfig)
  uses high priority for a user-visible incoming call. Data values are
  strings. [TTL zero](https://firebase.google.com/docs/cloud-messaging/customize-messages/setting-message-lifespan)
  discards messages that cannot be delivered immediately.
* [APNs VoIP](https://developer.apple.com/documentation/usernotifications/sending-notification-requests-to-apns)
  uses a separate PushKit registration, the bundle ID plus `.voip`, priority
  10 and expiration zero. The empty `aps` dictionary accompanies the same
  six fields. The receiver still checks the deadline. The lab accepts only
  synthetic token references and example bundle identifiers.
* No identities, addresses, actions, credentials or media are forwarded.
  Both builders reject cancellation. Resolve caller details and terminal
  events over the authenticated HA session as described in Apple's
  [PushKit guidance](https://developer.apple.com/documentation/pushkit/responding-to-voip-notifications-from-pushkit).

## Android lab sender

Use `fcmHttpV1Start(snapshot, registration, nowMs)` for the
[FCM HTTP v1 API](https://firebase.google.com/docs/reference/fcm/rest/v1/projects.messages/send).
It returns `{ tokenRef, message }`. The Android lab package is fixed to
`io.homeassistant.companion.android.debug`. HTTP v1 encodes the zero lifetime
as `"0s"`. The Admin SDK helper `fcmStart` uses numeric milliseconds.

1. Enrol a single test installation while its authenticated HA connection is
   active. Check that the device and login match the user's call preference.
   Associate an opaque reference with the current registration token.
2. Keep online delivery on the HA WebSocket. If the socket is gone, recheck
   the consented binding and the ringing invitation immediately before send.
   Drop cancelled or answered calls. Never reuse a snapshot for a retry.
3. Build the message, resolve its reference to that same installation and
   supply the token only in the trusted sender. Use `validate_only: true`
   for a dry run. A successful response validates the request. To verify
   delivery, also observe the Android callback and the authenticated replay.
4. On receipt the phone asks its existing connection manager to reconnect.
   HA sends the original invitation if it is still live. The phone retrieves
   caller details from HA and waits for a manual answer. Media negotiation
   stays with the provider.

Keep OAuth credentials and registration tokens out of the app sources,
logs and examples. The [HA lab](https://github.com/n-IA-hane/core/tree/lab/companion-calls/companion_lab)
can attach an in-memory wake callback. This repository does not run a public
gateway or grant access to the official Companion delivery service.

## Android 17 delivery check

On December 15, 2026 a private HA adapter and a separate sender used the
HTTP v1 builder with a dedicated Firebase project. We interrupted the test
phone's HA socket before the SIP call, kept Google Play services online
and restored the route to HA just before dispatch. Android logged an FCM
callback, an immediate reconnect and the original invitation over HA.
Both the HA server and Android process stayed running.

| Case | FCM callback | First Android call notification |
| --- | ---: | ---: |
| Socket open, screen locked | No push | 110 ms |
| Socket closed, screen locked | 259 ms | 331 ms |
| Socket closed, forced Doze | 297 ms | 440 ms |
| Caller cancelled before dispatch | No push | None |
| Caller cancelled while ringing | 267 ms | 332 ms, then removed |

These are single observations from the SIP INVITE on an Android 17 Google
Play emulator. The times include the lab's network controls. A system
notification is a separate observation from a lit display. Android Telecom
reported ringing in Doze, but the display stayed off. Pressing the power
button revealed the incoming call on the lock screen. We unlocked to answer.
We measured audio in both directions through TURN after answer. Neither
cancellation allocated media.

We made four real deliveries, including another disconnected run with the
screen unlocked. All four reached the Android callback. The sender and adapter
were private lab tools. This test did not cover process death, a physical
handset, a cellular network or Apple delivery.

The ordered start/end traces in the fixture exercise client behavior. The
builders hold no call state and never replay a trace on the network.
