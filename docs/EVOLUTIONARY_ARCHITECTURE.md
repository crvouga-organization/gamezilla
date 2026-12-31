# Evolutionary Architecture

**Every deployment must be backward compatible.** A player can keep playing
through an upgrade, immediate rollback and redeployment. Their moves, results
and shared history must survive. Nobody has to coordinate upgrades.

[Optimistic CI/CD](OPTIMISTIC_CI_CD.md) lets us ship while verification is
offline. Design by Contract enforces preconditions, postconditions and
invariants in running code. Evolutionary Architecture extends those contracts
across versions. A successful test can find evidence for a specific transition.
It cannot make a destructive write reversible.

## Who still needs the old behavior?

Define A as an existing consumer or rollback version and B as the change.
Support every combination that can coexist. Count consumers independently
of how many merges have happened since they shipped.

| Boundary | Minimum support and retirement evidence |
| --- | --- |
| Web service | Keep the current deployment and its last eligible fully deployed predecessor interoperable. Include every other selectable rollback target until withdrawn. Check provider history for abandoned versions. |
| Browser | Keep an active game playable through completion. Plan for old tabs to load lazy chunks for at least 14 days after replacement. Keep immutable URLs. A tab can skip many releases. |
| Installed app | Support every distributed native lane still in service, including devices that missed OTA. The current lane comes from the [client version](../apps/client/package.json). A newer bundle or a quiet week does not retire an install. |
| API, events and sync | Preserve every supported wire contract through the last offline retry, queued operation, leased callback and rollback reader. Sync currently uses protocol 4. Protocol 3 remains unsupported. |
| Games and records | Pin the meaning of rules, move encodings, seeds, clocks and outcomes for the lifetime of each game and replay. Keep readers for all retained history, subject to deletion and privacy obligations. |

If evidence is missing, keep the old representation. An empty queue today
cannot establish that an offline client has no pending work. Record which
clients, provider versions, saved rows and replays justify any retirement.

## Change the reader before the writer

1. **Expand.** Teach A to read both shapes, preserve unknown data it does
   not own and default missing fields explicitly. Keep validation, permissions,
   uniqueness and account boundaries intact. Give incompatible semantics a new
   name or version. Deploy this reader before producing the new shape.
2. **Migrate.** Keep the old representation authoritative while A can write.
   Update both forms atomically in B where required. Use a stable request ID,
   a uniqueness constraint and an expected revision. Retry an interrupted
   write from durable progress. Reconcile conflicts without overwriting a
   later edit. Preserve the original result for duplicate requests.
3. **Contract.** Retire a representation in a separate change after every
   dependent reader, writer and rollback target has expired or migrated.
   Preserve a replay path. Never repurpose a tombstoned name, enum value or
   codec tag. A rollback switches code and keeps all data written by B.

For example, add a nullable caption alongside a body. During overlap an old
device can still edit the body after the caption was copied. Read the body
until those writers retire and reconcile the final differences before using
the caption. A one-time copy cannot keep two mutable fields synchronized.

## What the implementation protects

- **Schema.** [Postgres expansion metadata](../platform/db/db-schema-postgres-shared/src/schema-release.ts)
  identifies later managed columns for older release-aware reconciliation.
  Unexpected drift still fails. A same-type `onlineFrom` declaration opts
  into [bounded copies](../platform/db/db-schema-postgres-shared/src/online-backfill.ts)
  during hourly database maintenance. Each pass fills up to 1,000 null targets per column, skips
  locked rows and leaves explicit values alone. No app data is opted in by
  this example. Older binaries cannot acquire this reader retroactively.
- **Operations.** [Sync workers](../platform/sync-engine/sync-engine-server/src/operation-worker.ts)
  claim work they implement. Accepted newer work stays durable through rollback.
  Keep the same serialization key for dependent operations. A stale event
  handler cannot settle another attempt. External effects still require a
  provider idempotency key. Introduce a capability before clients submit
  new commands to an older server. Unknown uploads can still be rejected.
- **Games.** Check the durable room tip inside the transaction and the
  checkpoint before replacing live state. Apply only the next move revision
  for the same active game. Recover a gap from authoritative state. Preserve
  old events and snapshots. A rule change that alters replay needs a separate
  reducer selected by persisted position before starting new games.
  [Turn games](../platform/turn-game/turn-game-shared/src/game-rules.ts)
  can register `retainedRules` for distinct position formats under the same
  game ID, family and seats. First ship A as default with B readable, then
  B as default with A readable. Ambiguous positions fail closed. This does
  not version simulations or distinguish two meanings of identical bytes.
  Keep room v3 keys and full move events readable. History retains legacy
  and compact v1 readers. Preserve a readable summary when replay fails.
- **Distribution.** [Web assets](../apps/stack/src/retained-assets.ts) use
  weekly archives with a 21-day lifecycle and a legacy fallback. A cached
  miss expires in five seconds. Archival runs independently after deployment.
  The storage window starts at successful archival. A delayed or failed
  copy, or a long-lived build whose archive expired, can fall short of the
  browser target. [Mobile publication](../apps/stack/scripts/publish-mobile-update.ts)
  binds bytes to a checksum before advertising a native version. A conflicting
  retry fails. Web rollback leaves OTA, voice and answer publications intact.
  Publish immutable files first and replace each index last. Keep earlier
  files accessible without exposing private or revoked data.

## Evidence and recovery

Exercise A → B → A → B on the **same** storage. Start with a historical
fixture, connect both clients, make a move, interrupt a write, retry it,
and let a late worker finish. Read through both versions at each step.
Assert identity, ordering, authorization, one logical effect, unchanged
history and progress in an unrelated game. Include a corrupt or unsupported
record. Isolate it and preserve the bytes for investigation.

Examples include [schema rollback](../platform/db/db-schema-postgres-server/tests/rolling-schema.test.ts),
[HTTP operations](../platform/sync-engine/sync-engine-server/tests/operation-version-skew.test.ts),
[active games](../product/play/game-session-shared/tests/authoritative-turn-match.contract.test.ts),
[history](../product/play/game-session-server/tests/match-history-dual-read.test.ts)
and [open tabs](../apps/stack/tests/retained-assets.test.ts). These are
focused fixtures and adapters. They do not exercise every deployed binary.

Record the build SHA, deployment ID, schema and codec versions, operation
or game revision, sanitized failure and deterministic replay input. Follow
the [runbook](DELIVERY.md) for recovery and GitHub Issues. Verification,
reporting and repair run asynchronously. Runtime authorization and safe
writes remain mandatory even when every check is offline.
