# Companion call wake simulator

This directory is outside the deployed Firebase functions. The two pure
builders accept an in-memory call snapshot, synthetic registration and clock.
They return request fragments. No tokens, SDKs, credentials or network calls
are needed. Nothing registers a route or modifies ordinary notifications.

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

The ordered start/end traces in the fixture exercise client behavior. The
builders hold no call state and never replay a trace on the network.
