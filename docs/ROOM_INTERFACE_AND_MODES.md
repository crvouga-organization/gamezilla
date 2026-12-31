# Room Interface and Modes (Item 7 Design Specification)

> Design specification for the unified per-room configuration interface encapsulating all execution, storage, framing, clock, pairing, and transport modes inside `platform/room`.
> Companion documents: [MATCH_TAMPERING_THREATS.md](MATCH_TAMPERING_THREATS.md) (living red-team threat matrix) and [COST_AND_SYNC.md](COST_AND_SYNC.md) (cost & local-first sync rules).
> Enforcement policy: preserve the last valid match state, refuse tampered/invalid requests, and emit non-PII `match.tamper_refused` records. **Never auto-punish accounts.**

## Compatibility during active play

Follow [Evolutionary Architecture](EVOLUTIONARY_ARCHITECTURE.md). Keep each
game on its original rules and preserve stored moves across rollback.
A command must match the persisted log tip. Check the live checkpoint too
when a simulation can advance without another event. Move deltas apply only
at the next revision. Restore authoritative state on gaps. Preserve support
for full moves while exercising compact events against historical positions.
For a turn game with distinct position formats, register the other editions
in `retainedRules`. Use `byId` for a new game and `turnsForPosition` for
an existing one. Keep simulation codecs independently backward compatible.

## 1. Architectural Boundary: `platform/room` Hides Everything

Callers (`product/play/*`, `product/spaces/*`, `product/app-shell/*`) **never** configure or observe WebRTC peer connections, ICE candidates, TURN credentials, handover state machines, referee placement, or nearby transports. A caller declares only:

1. Its pure game/space `RoomModule` (`initial`, `decide`, `reduce`, optional `audience`, `groupedSaves`, `connections`).
2. A declarative `RoomModeConfig` describing high-level product facts (stakes, information visibility, clock policy, whether participants are mutually verified unblocked friends, offline eligibility, and desired cost-saving optimizations).

All transport selection, one-way fallback transitions, SDP sanitization, TURN minting, replay verification, and DO hibernation/usage accounting live strictly inside `platform/room`.

## 2. Unified Per-Room Configuration Interface

> Status: design target. Today `RoomModule` exposes `groupedSaves`, `audience`, `live`, and `connections` (see `platform/room/room-shared/src/types.ts`). Every mode flag below beyond `server-full`, `server-grouped`, and the baseline `lazy-setup-V` hardening is **disabled** until its red-team preconditions in [MATCH_TAMPERING_THREATS.md](MATCH_TAMPERING_THREATS.md) are closed and verified.

```ts
export type RoomStakes = 'casual' | 'rated';

export type RoomVisibility = 'open-info' | 'hidden-info';

export type RoomClockPolicy =
  | { readonly kind: 'untimed' }
  | { readonly kind: 'daily' }
  | { readonly kind: 'timed'; readonly authoritative: 'server' };

/**
 * High-level relationship fact supplied by the gateway from Postgres
 * (`friends` + bidirectional `friends_blocks` check in the same read wave).
 * Any unknown, stale, errored, or blocked state MUST fail closed to 'stranger'.
 */
export type RoomRelationshipFact = 'verified-unblocked-friends' | 'stranger';

export type RoomDurabilityMode =
  | 'server-full'      // Baseline: synchronous DO commit per command before ack.
  | 'server-grouped'   // Item 11: groupedSaves while >= 2 keepers hold sealed entries.
  | 'server-end-only'; // Item 12 / N: casual-only unsaved tail; terminal & private sync.

export type RoomTransportMode =
  | 'server'           // Default Durable Object WebSocket transport.
  | 'direct'           // Friends P2P with relay fallback (never strangers).
  | 'relayed'          // TURN-only P2P (`iceTransportPolicy: 'relay'`).
  | 'nearby-offline';  // Off-grid local play; strictly isolated from standings.

export type RoomOptimizationFlags = {
  /** Item V: defer DO wake until room readiness / first real move. */
  readonly lazySetup: boolean;
  /** Item AA: compact moves-only wire frames without full-state resend. */
  readonly movesOnlyFrames: boolean;
  /** Item AB: derive clocks from move timestamps + one alarm per deadline. */
  readonly lazyClocks: boolean;
  /** Item AF: wave-based matchmaking pairing to reduce contention/cold wakes. */
  readonly wavePairing: boolean;
  /** Item AG: client-checked move stream + full deterministic server replay at end. */
  readonly clientCheckedEndReplay: boolean;
};

export type RoomParticipantPolicy = {
  readonly relationship: RoomRelationshipFact;
  /** If either side requests relay-only, transport resolves to 'relayed' or 'server'. */
  readonly relayOnlyRequested: boolean;
};

export type RoomModeConfig = {
  readonly moduleName: RoomModuleName;
  readonly stakes: RoomStakes;
  readonly visibility: RoomVisibility;
  readonly clock: RoomClockPolicy;
  readonly durability: RoomDurabilityMode;
  readonly transport: RoomTransportMode;
  readonly participants: RoomParticipantPolicy;
  readonly optimizations: RoomOptimizationFlags;
};
```

### Resolution Rule (Fail-Closed Inside `platform/room`)

`resolveEffectiveRoomMode(config)` is a pure, fail-closed resolver inside `platform/room`:

- Unknown or malformed `stakes` fails closed to `'casual'` (matching `stakesOf` / `askedStakes`, RT-11); new matches and searches always persist explicit `'rated'` or `'casual'`.
- Unknown, stale, errored, or blocked `relationship` fails closed to `'stranger'` (bidirectional `friends_blocks` check in `multiplayerRoomGrants`, RT-17).
- Any `'rated'` or `'hidden-info'` or `{ kind: 'timed' }` match overrides `transport` to `'server'` and overrides `durability` to `'server-full'` (or `'server-grouped'` only for ongoing non-terminal open-info moves once verified).
- Any `relayOnlyRequested: true` overrides `'direct'` to `'relayed'` (or `'server'` if server relay is cheaper).
- `reuse-U` (DO slot reuse across matches) is **unrepresentable** in `RoomModeConfig`.

## 3. Mode Catalog

| Mode / Item | Layer | Summary | Current Status |
|---|---|---|---|
| **`server-full`** | Durability | Every command persists to DO KV transaction before broadcast/ack. | **Shipped** (baseline). |
| **`server-grouped`** (Item `11`) | Durability | `groupedSaves` coalesces ongoing non-terminal open-info moves in memory + sealed holder attachments while `>= 2` keepers hold entries. Terminal, private, and effect-bearing moves save synchronously. | **Shipped** (hardened RT-03, RT-08, RT-13, RT-16). |
| **`server-end-only`** (Item `12`, `N`) | Durability | Casual-only unsaved tail for ongoing non-terminal open-info moves; flush only on detach, game end, timeout, or risk. Discloses RT-07 blunder-rollback risk. | **NO-GO as specified**; conditional GO for casual open-info ongoing moves after RT-03, RT-04, RT-08, RT-13, RT-18, RT-19. |
| **`lazy-setup-V`** | Optimization | Defer waking the Match DO until players actually enter / play the first real move. Setup/pairing lives in Postgres until genesis inside `blockConcurrencyWhile`. | **Conditional GO** (lowest-risk cost saving) after RT-12 HKDF ticket split, RT-04, RT-11 cooldowns, RT-17. |
| **`AA`** (moves-only frames) | Wire / Framing | Transmit compact move deltas rather than full board/state snapshots on each ply; clients fold onto their verified local prefix and resync on gap. | **Planned**; must preserve `MESSAGE-ORDERING`, `INFORMATION-CONFIDENTIALITY`, and safe-integer `seq` bounds (RT-16). |
| **`AB`** (lazy clocks) | Clock | Never store ticking clock rows beside moves; compute elapsed time from server-stamped `LogEntry.ts` (RT-18/B-01) and arm at most one DO alarm per remaining deadline (`DoAlarmHub`). | **Baseline implemented** for server DO matches (`timed-match-object.test.ts`). Timed rated P2P remains prohibited (RT-02). |
| **`AF`** (wave pairing) | Matchmaking | Batch opponent pairing in short waves to amortize lock/read pressure and cold wakes while keeping sorted `SELECT ... FOR UPDATE` locks (RT-09). | **Planned**; must keep explicit `stakes`, slot-overwrite guards, and `friends_blocks` checks. |
| **`AG`** (client-checked + full server replay at end) | Durability / Verification | Clients validate moves locally during untimed/casual open-info play and upload the signed hash-chained transcript for full deterministic server replay before settlement (aligns with `batched-P` / `roomless-S`). | **NO-GO as specified**; conditional GO for untimed casual open-info turns after RT-01, RT-08, RT-09, RT-10, RT-11, RT-14. |
| **`direct`** | Transport | Friends-only WebRTC P2P data channel with relay fallback. | **NO-GO as specified**; conditional GO for untimed/daily casual open-info friends play (no free-text chat, mutual relay-only toggle) after RT-01, RT-05, RT-10, RT-11. |
| **`relayed`** | Transport | TURN-only P2P (`iceTransportPolicy: 'relay'`), zero direct IP exposure. | **NO-GO as specified**; conditional GO after all `direct` fixes + RT-05 SDP/TURN sanitization + RT-10 AEAD/DTLS + RT-16 TURN quotas. |
| **`nearby-offline`** | Transport | Off-grid local device-to-device transport for casual couch/travel play. | **NO-GO for rated / timed / hidden / standing**; GO strictly isolated from `ratings`, `casual_games`, streaks, achievements, quests, and leaderboards. |

## 4. Non-Negotiable Invariants

### 4.1 One-Way Fallback

```text
direct -> relayed -> server -> settled
```

(Short-circuiting directly along `direct -> server -> settled` is permitted when relay is unavailable or more expensive.)

- Transitions are **monotone and irreversible** within a single match ID.
- A match that falls back to `relayed` or `server` **never** returns to `direct` mid-match.
- A rematch creates a **new** match ID (opaque UUID + `rematch_of` follow-up for RT-12; currently `rematch:` prefix nesting is capped at `MAX_REMATCH_DEPTH = 2`) and may start at `direct` again if both participants qualify.
- Either participant may unilaterally trigger fallback to `server` to defeat loss-dodging/withholding (T-04).
- `settled` is strictly absorbing (RT-04): once `outcome !== 'ongoing'`, outcome, reason, winners, rating diff, board, and clocks cannot change (only `deleted:<id>:<side>` redaction and post-game agreement clears are permitted).

### 4.2 Friends vs Strangers & Zero IP Leakage

- **Friends** (`verified-unblocked-friends`, no `relayOnlyRequested`): may use `direct` with automatic one-way fallback to `relayed` -> `server`.
- **Strangers** (or any unknown, stale, errored, or blocked friendship): fail closed to `relayed` (`iceTransportPolicy: 'relay'`) or `server` if cheaper.
- **No direct IP leaks**:
  - Never record client IP addresses in signalling frames, telemetry, logs, or errors.
  - Strict allowlist SDP re-serializer + TURN IP allowlist + strip `a=rtcp:`, `raddr`, and `rport` before forwarding SDP/ICE (RT-05).
  - Bidirectional `friends_blocks` check runs in `multiplayerRoomGrants` (RT-17) and again before the first SDP/ICE exchange.

### 4.3 Single Source of Truth

| Store | Role | Allowed Data |
|---|---|---|
| **Postgres** | Sole lasting store | Matches, ratings, player slots, setups, hands, hidden state, friendships, blocks, receipts, history. |
| **Durable Objects** | In-flight state only | One active room per match (`reuse-U` prohibited), in-flight event log, dedup verdicts, active alarms. Cleared via `forget()` once settled (`lastWord`). |
| **R2** | Rebuildable / user-upload files | Derived artifacts, exports, and user uploads; never sole authority for match results or ratings. |
| **Devices** | Copies only | Cached history, queued predictions, sealed in-flight entries — except approved local preferences, bookmarks, notes, and unshared solo spaces. |

### 4.4 Cost Observability (`M2`: `room.usage_summary`)

`RoomDurableObjectAdapterBase` tracks lightweight in-memory per-module counters with **zero extra DO storage writes** and emits one non-PII `room.usage_summary` structured event via `emitRoomUsageSummary` (defaulting to `@platform/observability-shared/log` `recordStructuredLog`, with an optional injectable `onUsageSummary` sink for tests) on `last_detach` or `forgotten`:

- `event`: `'room.usage_summary'`
- `moduleName`: validated lowercase kebab-case `RoomModuleName` (separates match rooms from space rooms)
- `trigger`: `'last_detach' | 'forgotten'`
- `storageWrites`, `storageReads`, `connectionsOpened`, `commandsHandled`, `awakeMs`, `hibernationRestores`

No user IDs, actor IDs, client IDs, room IDs, topics, or payloads are ever included.

## 5. No-Holes / Tampering Verdict Matrix

Aligned directly with [MATCH_TAMPERING_THREATS.md](MATCH_TAMPERING_THREATS.md):

| Feature / Mode | Verdict | Reason / Threat ID |
|---|---|---|
| **`reuse-U`** (DO slot reuse) | **HARD NO-GO** | Violates one DO per match; missing `deleteAlarm()`, `lastSeq === 0` skip, no `incarnationId` isolation (RT-06, T-12). |
| **Rated timed P2P** (`direct` / `relayed`) | **HARD NO-GO** | Client-side clocks can be paused/backdated; competitive timed play requires server/DO clock witness (RT-02, T-03). |
| **Rated `N` / `server-end-only`** | **HARD NO-GO** | Residual quiet-blunder rollback risk (RT-07, T-14); rated games require synchronous `server-full` or verified non-terminal `server-grouped` only. |
| **Hidden-info P2P** (`battleship`, `hearts`, `word-tiles`) | **HARD NO-GO** | Peer hosting exposes private state/hands/boards; hidden-info games stay strictly server-only (RT-13, T-08). |
| **`direct` (friends P2P)** | **NO-GO as specified** | Conditional GO only for untimed/daily casual open-info unblocked friends (no free-text chat, mutual relay-only toggle) after RT-01, RT-05, RT-10, RT-11. |
| **`relayed` (TURN-only P2P)** | **NO-GO as specified** | Conditional GO for untimed/daily casual open-info turn games after all `direct` fixes + RT-05, RT-10, RT-16. |
| **`server-N` / `server-end-only`** | **NO-GO as specified** | Conditional GO for casual/low-stakes ongoing non-terminal open-info moves after RT-03, RT-04, RT-08, RT-13, RT-18, RT-19. |
| **`AG` / `batched-P`** | **NO-GO as specified** | Conditional GO for untimed/casual open-info turn games after RT-01, RT-08 (all-or-nothing batch validation), RT-09, RT-10, RT-11, RT-14. |
| **`roomless-S`** | **NO-GO for timed / rated** | Conditional GO for untimed casual/daily async turns after RT-01, RT-04, RT-09, RT-10, RT-11, RT-14. Forbid client-asserted timeout wins. |
| **`lazy-setup-V`** | **CONDITIONAL GO** | Lowest-risk cost saving after RT-12 HKDF ticket split, RT-04, RT-11 cooldowns, RT-17. |
| **`nearby-offline`** | **NO-GO for rated / timed / hidden / standing** | GO strictly as isolated local casual play; excluded from `ratings`, `casual_games`, streaks, achievements, quests, and leaderboards (RT-10, RT-11, RT-14). |
| **`LocalSimulationRelay`** | **Isolated only** | Client-asserted simulation output must stay strictly disjoint from `rateFinishedGame` and rated standings (RT-20, T-17). |

## 6. Formal Verification and Fault-Injection Plan

All future mode activations must pass four verification gates inside `platform/room/room-formal-harness` and the room/matchmaking harnesses, mapped to `platform/room/room-formal-harness/formal/assurance-case.json`.

### 6.1 TLA+ Model Checking (`platform/room/room-formal-harness/formal/tla/`)

- **Existing baseline specs & configs**:
  - `room.tla`: `safe-rooms.cfg`, `safe-faults-crash.cfg`, `safe-faults-commit-crash.cfg`, `safe-faults-disconnect.cfg`, `safe-faults-network.cfg`, `safe-attack-forged.cfg`, `safe-attack-system.cfg`, `safe-versions.cfg`, `liveness.cfg`, and mutants (`mutant-forged-identity.cfg`, `mutant-system-id-client-commit.cfg`, `mutant-no-dedup.cfg`, `mutant-ack-before-durable.cfg`, `mutant-cross-room-routing.cfg`, `mutant-dependent-writes.cfg`, `mutant-unguarded-system-commit.cfg`, `mutant-no-version-gate.cfg`, `mutant-liveness-no-fairness.cfg`).
  - `unsaved.tla`: `unsaved-safe-crash.cfg`, `unsaved-liveness.cfg`, nightly stress configs (`unsaved-nightly-*.cfg`), and mutants (`unsaved-mutant-one-is-enough.cfg`, `unsaved-mutant-leaves-moves-behind.cfg`, `unsaved-mutant-forgets-own-moves.cfg`, `unsaved-mutant-waits-alone.cfg`, `unsaved-mutant-crash-goes-unnoticed.cfg`).
- **New mode specs & negative mutants required before rollout**:
  - `OneWayFallback`: prove no trace transitions `relayed -> direct`, `server -> direct`, `server -> relayed`, or `settled -> *`; add mutant allowing mid-match upgrade back to `direct`.
  - `SignedTranscript` (`direct`, `relayed`, `AG`/`batched-P`): prove equivocation (`entryHashA !== entryHashB`, RT-10) cannot settle both forks and bounded handover completes or falls back to `server` (RT-01).
  - `LazySetupV`: prove concurrent first-join wakes yield a single idempotent genesis and Pairing Ticket cannot replay as WS ticket (RT-12).
  - `RelayIpNoLeak`: prove strangers and blocked pairs never observe non-relay candidates even under stale friendship caches (RT-05, RT-17).
  - `NearbyIsolation`: prove `nearby-offline` outputs never reach standing/rating tables.

### 6.2 Lean 4 Proofs (`platform/room/room-formal-harness/formal/lean/roomproofs/`)

- **Existing baseline modules**: `model.lean`, `kernel.lean`, `authority.lean`, `dedup.lean`, `invariants.lean`, `projection.lean`, `recovery.lean`, `client.lean`, `negative.lean`, `obligations.lean`, `axioms.lean`.
- **New proof obligations**:
  - `resolveEffectiveRoomMode` fail-closed soundness: rated/timed/hidden configs never resolve to P2P, `server-end-only`, or `nearby-offline`; unknown/blocked relationship never resolves to `direct`.
  - One-way fallback monotonicity theorem over the transport state machine.
  - Replay equivalence theorem for `AG` (`clientCheckedEndReplay`): deterministic fold of accepted transcript equals server-computed state hash.
  - `AA` moves-only frame reconstruction preserves `client_prefix_survives_server_steps` and `project_noninterference`.

### 6.3 Mutation Testing & Scripted Mutants

- Extend `platform/room/room-adapter-durable-object-harness/tests/scripted-mutants.ts` and `platform/room/room-formal-harness/tests/mutation.test.ts` with targeted mutants for each new mode (e.g., skipping `friends_blocks`, allowing `server -> direct`, accepting stale `seq` in `AA`, skipping replay mismatch in `AG`, counting `nearby-offline` in `casual_games`).
- Keep existing baseline mutants green (including the follow-up update noted in `MATCH_TAMPERING_THREATS.md` for `notes-grow-without-end` and `a-phone-with-another-story-is-believed`).

### 6.4 Hostile-Client, DST, and Runtime Conformance Suites

- **Existing suites**:
  - `platform/room/room-server/tests/hostile-client.test.ts` (`RT-03`, `RT-08`, `RT-12`, `RT-13`, `RT-16`, `RT-17`, `RT-18`).
  - `product/play/game-matchmaking-shared/tests/hostile-match-tampering.test.ts` (`RT-04`, `RT-09`, `RT-11`).
  - `platform/room/room-adapter-durable-object-harness/tests/hostile-input.test.ts` and `usage-telemetry.test.ts` (`M2`).
  - `platform/room/room-formal-harness/tests/adversarial-dst.test.ts` and `adversarial-restart-fault.test.ts`.
- **Planned suites before enabling future modes**:
  - Real Cloudflare `workerd`/Miniflare DO conformance suite (`RT-18`/`B-10`): frozen `Date.now()`, hibernation wake/restore, UTF-8 attachment limits, output gates.
  - Hostile peer suite for `direct` / `relayed` / `AG`: forged signatures, equivocating forks, dropped handovers, mutated SDP lines (`a=rtcp:`, `raddr`, `rport`, host candidates), expired tickets, and TURN quota flooding.
  - `LocalSimulationRelay` boundary test ensuring zero reachability to `rateFinishedGame` or rated standings (RT-20).
