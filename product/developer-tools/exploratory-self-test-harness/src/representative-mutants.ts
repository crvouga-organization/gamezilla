import type { Mutant } from './mutant';

export const REPRESENTATIVE_MUTANTS: readonly Mutant[] = [
  {
    id: 'rooms/repeats-a-known-command',
    kind: 'duplicate effect',
    file: 'platform/room/room-server/src/room-server-command.ts',
    find: "if (prior !== null && conn.view.mode !== 'presence') {",
    replace:
      "if (prior?.kind === 'rejected' && conn.view.mode !== 'presence') {",
    breaks:
      'platform/room/specs/tally.feature: an interrupted change counts once',
  },
  {
    id: 'sync/applies-a-known-write-again',
    kind: 'duplicate effect',
    file: 'platform/sync-engine/sync-engine-server/src/replay-mutation-engine.ts',
    find: 'return claimed.length > 0;',
    replace: 'return claimed.length >= 0;',
    breaks:
      'platform/sync-engine/specs/notes-saved-once.feature: a note shows once for everyone',
  },
  {
    id: 'live-games/remembers-one-input-too-few',
    kind: 'duplicate effect',
    file: 'product/play/game-simulation-shared/src/simulation-inputs.ts',
    find: 'this.acknowledged.set(input.playerId, input.sequence);',
    replace: 'this.acknowledged.set(input.playerId, input.sequence - 1);',
    breaks:
      'platform/turn-game/turn-game-shared/src/simulation.ts: a repeated input is refused as a duplicate',
  },
  {
    id: 'sign-in/a-link-works-twice',
    kind: 'duplicate effect',
    file: 'platform/sign-in/sign-in-inhouse-server/src/email-link-repository.ts',
    find: '        AND consumed_at IS NULL\n',
    replace: '',
    breaks:
      'product/auth/specs/sign-in-link.feature: a sign-in link works once',
  },
  {
    id: 'sign-in/any-recovery-code-replaces-the-passkey',
    kind: 'wrong authorization',
    file: 'platform/sign-in/sign-in-inhouse-server/src/passkey-repository.ts',
    find: '        AND recovery_code_hash = ${args.codeHash}\n',
    replace: '',
    breaks:
      'product/auth/specs/passkey.feature: a recovery code gets a person back in once',
  },
  {
    id: 'game-sessions/a-move-leaves-the-draw-offer-open',
    kind: 'wrong state transition',
    file: 'product/play/game-session-shared/src/game-session-play.ts',
    find: "      moves,\n      drawOfferedBy: '',\n",
    replace: '      moves,\n',
    breaks:
      'product/play/specs/game-session-draw-offers.feature: a move clears a waiting draw offer',
  },
  {
    id: 'game-sessions/one-agreement-ends-the-game',
    kind: 'wrong state transition',
    file: 'product/play/game-session-shared/src/game-session-play.ts',
    find: 'return game.sides.every((side) => accepted.includes(game[side].person))',
    replace:
      'return game.sides.some((side) => accepted.includes(game[side].person))',
    breaks:
      'product/play/specs/multi-seat-games.feature: every person must agree to a draw',
  },
  {
    id: 'subscription/a-failed-payment-ends-it',
    kind: 'wrong state transition',
    file: 'platform/payments/payments-stripe-shared/src/subscription-status.ts',
    find: "return 'delinquent';",
    replace: "return 'ended';",
    breaks:
      'product/billing/specs/payment-failures.feature: a failed payment stays paid inside grace',
  },
  {
    id: 'matchmaking/somebody-unavailable-keeps-waiting',
    kind: 'wrong state transition',
    file: 'platform/matchmaking/matchmaking-sql-shared/src/owner-repository.ts',
    find: 'WHERE owner_id = ${args.ownerId} AND deleted_at IS NULL',
    replace: 'WHERE owner_id = ${args.ownerId} AND deleted_at IS NOT NULL',
    breaks:
      'platform/matchmaking/specs/availability-and-details.feature: becoming unavailable ends a wait',
  },
  {
    id: 'rooms/keeps-new-commands-in-memory-only',
    kind: 'lost acknowledged operation',
    file: 'platform/room/room-client/src/room-client.ts',
    find: '    this.persist.queueChanged();\n',
    replace: '',
    breaks:
      'platform/room/specs/tally.feature: a waiting change is kept when the app closes unexpectedly',
  },
  {
    id: 'matchmaking/says-stopped-and-goes-on',
    kind: 'lost acknowledged operation',
    file: 'platform/matchmaking/matchmaking-sql-shared/src/search-commands.ts',
    find: 'SET deleted_at = ${iso}, updated_at = ${iso}, ended_at = ${nowMs}',
    replace: 'SET updated_at = ${iso}',
    breaks:
      'platform/matchmaking/specs/competing-waits.feature: stopping first prevents a match',
  },
  {
    id: 'sync/a-refresh-hides-waiting-writes',
    kind: 'lost acknowledged operation',
    file: 'platform/sync-engine/sync-engine-client/src/merge.ts',
    find: "      const rebased = await observeSync('rebase', () =>\n        rebasePending(tx, deps, changed)\n      );\n",
    replace: '    const rebased = false;\n',
    breaks:
      'platform/sync-engine/specs/notes-offline.feature: a note written offline shows for its writer',
  },
  {
    id: 'storage/a-value-stays-removed',
    kind: 'lost acknowledged operation',
    file: 'platform/kv/kv-postgres-shared/src/impl-postgres.ts',
    find: 'SET value = excluded.value, updated_at = excluded.updated_at, deleted_at = NULL',
    replace: 'SET value = excluded.value, updated_at = excluded.updated_at',
    breaks:
      'platform/kv/kv-shared/src/kv-contract.ts: put then get returns value',
  },
  {
    id: 'rooms/an-ended-sign-in-still-acts',
    kind: 'wrong authorization',
    file: 'platform/room/room-server/src/session-grant.ts',
    find: 'if (!Number.isFinite(expiresAt) || expiresAt <= nowMs) return false;',
    replace: 'if (!Number.isFinite(expiresAt)) return false;',
    breaks:
      'platform/room/room-harness/tests/session-readmission.contract.test.ts: a lapsed session is refused until its device is admitted again',
  },
  {
    id: 'matchmaking/anybody-stops-a-wait',
    kind: 'wrong authorization',
    file: 'platform/matchmaking/matchmaking-sql-shared/src/search-commands.ts',
    find: 'WHERE id = ${input.participantId} AND owner_id = ${input.ownerId} AND deleted_at IS NULL\n      RETURNING id`);\n    const result = { removed:',
    replace:
      'WHERE id = ${input.participantId} AND deleted_at IS NULL\n      RETURNING id`);\n    const result = { removed:',
    breaks:
      'platform/matchmaking/specs/search-identity.feature: only the person waiting can stop that wait',
  },
  {
    id: 'sign-in/an-unverified-address-opens-the-account',
    kind: 'wrong authorization',
    file: 'platform/sign-in/sign-in-inhouse-server/src/identity-linker.ts',
    find: 'if (identity.emailVerified && verified !== undefined) {',
    replace: 'if (verified !== undefined) {',
    breaks:
      'product/auth/specs/matching-accounts.feature: both email addresses are verified',
  },
  {
    id: 'spaces/every-device-acts',
    kind: 'wrong authorization',
    file: 'product/spaces/spaces-shared/src/space-device-control.ts',
    find: '    !spaceDeviceInControl(control, envelope.clientId) ||\n    control?.token !== envelope.token\n',
    replace: '    control === undefined\n',
    breaks:
      'product/spaces/specs/space-device-control.feature: older offline changes cannot alter shared play',
  },
  {
    id: 'rooms/keeps-a-timer-after-closing',
    kind: 'missing cleanup',
    file: 'platform/room/room-client/src/room-client.ts',
    find: "    this.syncRetry.cancel();\n    this.receipts.end('closed');\n",
    replace: "    this.receipts.end('closed');\n",
    breaks:
      'product/spaces/space-realtime-scenarios-harness/src/space-invariants.ts: a device that closed the space runs none of its timers',
  },
  {
    id: 'rooms/keeps-a-closed-connection',
    kind: 'missing cleanup',
    file: 'platform/room/room-server/src/room-server.ts',
    find: 'if (this.connections.delete(id)) this.broadcastRoster();',
    replace: 'if (this.connections.has(id)) this.broadcastRoster();',
    breaks:
      'platform/room/specs/presence.feature: only people who are online are shown present',
  },
  {
    id: 'spaces/somebody-who-left-keeps-control',
    kind: 'missing cleanup',
    file: 'product/spaces/spaces-shared/src/space-members-messages.ts',
    find: '      delete controls[evt.payload.memberId];\n',
    replace: '',
    breaks:
      'product/spaces/specs/space-device-control.feature: the first connected viewing device controls',
  },
  {
    id: 'sign-in/keeps-a-used-confirmation',
    kind: 'missing cleanup',
    file: 'platform/sign-in/sign-in-inhouse-server/src/identity-linker.ts',
    find: '    await this.pending.consume(pending.id);\n    if (existing === null ||',
    replace: '    if (existing === null ||',
    breaks:
      'product/auth/specs/matching-accounts.feature: only an outside account of the matching account confirms it',
  },
  {
    id: 'sync/one-failed-upload-stops-the-queue',
    kind: 'wrong retry',
    file: 'platform/sync-engine/sync-engine-client/src/mutation-upload-queue.ts',
    find: '      await this.recoverUploadError(error);\n    }\n    return this.running;',
    replace:
      '      await this.recoverUploadError(error);\n      return false;\n    }\n    return this.running;',
    breaks:
      'platform/sync-engine/specs/notes-offline.feature: a note written offline reaches others',
  },
  {
    id: 'rooms/keeps-a-silent-connection',
    kind: 'wrong retry',
    file: 'platform/room/room-client/src/room-sync-retry.ts',
    find: '      retries += 1;\n      args.reconnect();\n',
    replace: '      retries += 1;\n',
    breaks:
      'product/spaces/specs/space-disconnect-reconnect.feature: somebody whose connection comes back is there',
  },
  {
    id: 'storage/a-conflict-counts-as-a-failure',
    kind: 'wrong retry',
    file: 'platform/outbox/outbox-shared/src/run-delivery.ts',
    find: '  } catch (error: unknown) {\n    if (isTransientConflict(error)) throw error;\n',
    replace: '  } catch (error: unknown) {\n',
    breaks:
      'platform/sql/sql-client-shared/tests/conflict-retry.test.ts: a conflicting transaction runs again',
  },
  {
    id: 'subscription/a-repeated-request-opens-another-checkout',
    kind: 'wrong retry',
    file: 'platform/payments/payments-stripe-server/src/stripe-start-checkout.ts',
    find: '      idempotencyKey: `subscription-checkout:${args.customer}:${args.generation}`,\n',
    replace: '',
    breaks:
      'product/billing/specs/subscribe.feature: a person is charged for one subscription',
  },
  {
    id: 'rooms/waiting-commands-stay-behind',
    kind: 'broken recovery',
    file: 'platform/room/room-client/src/room-client-wire.ts',
    find: '  env.flushOutbound();\n',
    replace: '',
    breaks:
      'platform/room/specs/tally.feature: a change made offline reaches everyone once its maker is back online',
  },
  {
    id: 'rooms/a-restart-forgets-the-first-event',
    kind: 'broken recovery',
    file: 'platform/room/room-server/src/room-server-hydrate.ts',
    find: 'await storage.loadEventsAfter(topic, 0);',
    replace: 'await storage.loadEventsAfter(topic, 1);',
    breaks:
      'platform/room/room-harness/src/tiger-invariants.ts: the live room equals its log',
  },
  {
    id: 'live-games/a-restart-drops-the-saved-race',
    kind: 'broken recovery',
    file: 'platform/room/room-server/src/room-server-hydrate.ts',
    find: 'saved.atSeq > args.lastSeq',
    replace: 'saved.atSeq < args.lastSeq',
    breaks:
      'product/play/specs/game-sessions.feature: returning after time away shows the game session as it stands',
  },
  {
    id: 'storage/an-interrupted-index-stays-broken',
    kind: 'broken recovery',
    file: 'platform/db/db-schema-postgres-shared/src/driver.ts',
    find: '      await runIndexOp(tx, op, false);',
    replace: '      void op;',
    breaks:
      'platform/db/specs/execution.feature: a fresh run converges from every interrupted build outcome',
  },
  {
    id: 'sync/a-missed-push-goes-unnoticed',
    kind: 'invalid convergence',
    file: 'platform/sync-engine/sync-engine-shared/src/push-applied.ts',
    find: 'return BigInt(pushSeq) === BigInt(baseline) + 1n;',
    replace: 'return BigInt(pushSeq) >= BigInt(baseline) + 1n;',
    breaks:
      'platform/sync-engine/specs/notes-across-devices.feature: all devices show the notes',
  },
  {
    id: 'rooms/keeps-its-own-guess',
    kind: 'invalid convergence',
    file: 'platform/room/room-client/src/room-client-core.ts',
    find: "    if (!plainDeepEqual(predicted[i], present(entries[i], 'entries[i]').event))\n      return false;\n",
    replace: "    present(entries[i], 'entries[i]');\n",
    breaks:
      'platform/room/specs/tally.feature: every change anyone makes shows for everyone',
  },
  {
    id: 'sync/updates-only-rows-that-changed-everywhere',
    kind: 'invalid convergence',
    file: 'platform/sync-engine/sync-engine-client/src/merge-upsert.ts',
    find: "WHERE ${join(differences, ' OR ')}",
    replace: "WHERE ${join(differences, ' AND ')}",
    breaks:
      'platform/sync-engine/specs/notes-offline.feature: everyone agrees on every note',
  },
  {
    id: 'sync/a-hidden-app-forgets-fresh-reads',
    kind: 'invalid convergence',
    file: 'platform/sync-engine/sync-engine-client/src/subscription-runtime.ts',
    find: '    if (!this.running) return;\n    this.pending = mergePending(this.pending, scopes);',
    replace:
      '    if (!this.running || !this.foregrounded) return;\n    this.pending = mergePending(this.pending, scopes);',
    breaks:
      'product/friends/specs/relationships-after-time-away.feature: returning reveals friend requests sent while away',
  },
  {
    id: 'spaces/an-older-subscription-change-wins',
    kind: 'invalid convergence',
    file: 'product/spaces/spaces-shared/src/space-service-command.ts',
    find: 'change.revision < known',
    replace: 'change.revision < 0',
    breaks:
      'product/spaces/specs/space-remove-person.feature: a removed person who joins again is in the space',
  },
  {
    id: 'rooms/runs-commands-side-by-side',
    kind: 'concurrency',
    file: 'platform/room/room-server/src/room-server.ts',
    find: 'const run = this.chain.then(() => this.runSerial(work));',
    replace: 'const run = this.runSerial(work);',
    breaks:
      'platform/room/room-harness/src/tiger-invariants.ts: events are numbered without a gap or repeat',
  },
  {
    id: 'spaces/an-old-claim-takes-control',
    kind: 'concurrency',
    file: 'product/spaces/spaces-shared/src/space-device-control.ts',
    find: 'if ((control?.token ?? null) !== claim.expectedToken)',
    replace: 'if (control === undefined && claim.expectedToken !== null)',
    breaks:
      'product/spaces/specs/space-device-control.feature: reconnecting does not complete a refused handoff',
  },
  {
    id: 'storage/two-servers-change-the-tables-at-once',
    kind: 'concurrency',
    file: 'platform/db/db-schema-postgres-shared/src/catalog.ts',
    find: 'sql`SELECT pg_advisory_xact_lock(${RECONCILE_ADVISORY_LOCK_KEY}::bigint) AS locked`',
    replace: 'sql`SELECT ${RECONCILE_ADVISORY_LOCK_KEY}::bigint AS locked`',
    breaks:
      'platform/db/db-schema-postgres-server/tests/postgres-reconcile.integration.test.ts: concurrent reconcile serializes via advisory lock',
  },
  {
    id: 'subscription/a-payment-in-the-meantime-goes-unnoticed',
    kind: 'concurrency',
    file: 'platform/payments/payments-stripe-server/src/stripe-start-checkout.ts',
    find: 'const paidMeanwhile = await liveSubscription(args, customer);',
    replace: 'const paidMeanwhile = existing;',
    breaks:
      'product/billing/specs/subscribe.feature: subscribing again takes no second payment',
  },
  {
    id: 'app/a-screen-left-on-a-first-visit-hears-nothing',
    kind: 'broken recovery',
    file: 'product/app-shell/app-root-client/src/deferred-sync-engine.ts',
    find: '        stopListening?.();\n        stopListening = null;\n',
    replace: '        stopListening?.();\n',
    breaks:
      'product/app-shell/app-root-client/tests/deferred-reads-reconnect.test.ts: a screen that is shown again listens again',
  },
  {
    id: 'spaces/a-rejoined-tab-is-taken-for-another-device',
    kind: 'wrong state transition',
    file: 'product/spaces/spaces-client/src/space-open-rooms-context.tsx',
    find: 'if (!isBack && now.viewingIds.has(spaceId)) continue;',
    replace: '',
    breaks:
      'product/spaces/spaces-client/tests/space-rejoin-identity.test.tsx: a tab that stays on a space keeps one device id while its person leaves and joins again',
  },
  {
    id: 'games/a-finished-game-is-lost-with-its-space',
    kind: 'lost acknowledged operation',
    file: 'product/play/game-session-server/src/kept-sessions-consumer.ts',
    find: "if (change !== 'stopped' && change !== 'ended') return null;",
    replace: 'if (change) return null;',
    breaks:
      'product/play/game-session-server/tests/kept-sessions-consumer.test.ts: a game that ended just before its space stopped is kept with the room still there',
  },
];
