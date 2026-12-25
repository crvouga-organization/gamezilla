# Client worker checklist

Keep input and rendering responsive during sync, play, analysis and imports. Use **F01** to verify the remaining device risks. The ranks below are the original estimates.

[Latest pass](#frame-headroom) · [Actors](#actor-abstraction) · [Foundation](#foundation) · [1–15](#exceptional-return) · [16–35](#very-high-return) · [36–60](#high-return) · [61–90](#medium-return) · [91–111](#low-return) · [Verification](#verification) · [Work log](#work-log)

## Tracking progress

- Keep IDs stable. Add new candidates after W111. Check only verified decisions. Reopen on regressions.
- Log owner, date, decision, tests, measurements and next action. Group related IDs. Use **moved**, **optimized in place**, **kept on main** or **already covered**. Leave deferred work unchecked.
- Update on landing or when decisions change. Keep player data, tokens and private traces out.

## Frame headroom

2026-12-25 · Codex · Checked rows cover the listed workloads. [Earlier probes and ownership](CLIENT_WORKER_EVIDENCE.md) describe the baseline. Times are local fixture measurements. Byte comparisons use serialized payloads as a proxy for transfer volume.

- [x] **1, 8, 15 · Sync.** SQLite derives boot topics from changed tables and dependencies. A [membership index](../product/spaces/spaces-shared/tests/profile-foreign-topics.test.ts) lives for one refresh. With 1,000 profiles, 50 spaces and 600 memberships, median derivation fell from 121 to 0.6 ms over ten Bun runs. A 4,096-row refresh fell from 151,553 to 41 bytes. Indexed reconnect coverage for 1,000 scopes fell from 23–26 to 0.034 ms. Startup, repair and clear use one owner program in a transaction. Cold startup fell from 16 requests to 3, repair from 34 to 3. Both compiled programs passed cold and warm startup, subscription and replay on in-memory SQLite WASM. The controller retains auth, lifecycle, retry and external effects.
- [x] **2, 11 · Layout.** Twenty title updates caused 20 layouts instead of 60 in Chromium. Square fitting took two probes instead of five. Windowed lists mounted fewer than 20 rows for 500 games or 200 tournaments and fewer than 30 cards for 300 puzzles. The same ten of 164 browser assertions failed on both revisions. Parsing dates once cut the median sort for 5,000 history records from 14.6 to 1.3 ms in 30 Bun runs. The invite picker drew zero portraits while closed and fewer than 50 of 2,000 when opened.
- [x] **3, 5, 13, 14 · Play.** Player streams encode corrected Pong and Light Cycles positions. Across 1,200 simulated frames per game, steady UI encodes reached zero and combined response characters fell from 3.82M to 1.31M and 10.58M to 1.27M. Keep immediate control previews local. Cached trails and masks reduced geometry from 5.7 to 2.8 µs. Solo bot wake p95 stayed under 0.07 ms. Neither warrants another transfer. Matchmaking practice uses scheduled bot searches when offered and cancels stale answers.
- [x] **4, 6 · Rooms.** Actors patch committed state and reconcile deterministic commands. Permissions, randomness and device effects stay local. A hundred updates in a 256-member space fell from 968,896 to 98,025 bytes. Restoring 512 saved entries with one queued command needed one UI reduction.
- [x] **7 · SQL views.** Immutable pages and mapped rows cut median single-change work for 5,000 rows from 152 to 19 µs. Consumers requesting full arrays still materialize them.
- [x] **9, 10, 18 · Hosting.** All 26 actors started in both production bundles under Bun. The stack startup path used 1,961,357 of 1,998,000 bytes. Both install the [host](../product/app-shell/app-actors-client/src/actor-host.ts) and warm sync. Gameplay startup overlaps snapshot reads. [Delivery tests](../product/app-shell/app-actors-client/tests/actor-delivery.test.ts) cover pooled bursts, overflow and pressure. Yield after 24 callbacks or 1 ms. Reduce two slots to one after repeated misses. Restore after 24 stable frames. Realtime, rooms and sync bypass the queue. In each bundle, both games processed 21 snapshots and published 65 positions without tick regression while SQLite ran hundreds of membership refreshes. This checks progress only. Keep V01 and V11 open for real frames.
- [x] **12 · Replay.** [Seek tests](../product/play/game-session-client/tests/session-replay.test.tsx) cover stale results and worker loss. Five hundred seeks needed two requests or none with checkpoints. In a browser without a worker, history yields between games after eight records or 2 ms and retains finished pages on failure.
- [x] **16 · Media.** Chrome median main task over five runs fell from 53.4 to 2.2 ms for a 4,096 × 3,072 JPEG and 24.7 to 4.7 ms for a 4.4M-character export. A 16 MiB attachment took 2.1 ms on main instead of 5.8 ms but completion rose from 6 to 11.5 ms.
- [x] **17 · Diagnostics.** A bounded ring cut 10,000 events from 30.6 to 0.65 ms. Preparing 128 spans fell from 0.209 to 0.089 ms on main with a 0.48 ms round trip. Use the actor at 32 items. Keep small batches and lifecycle flushes local. Ingress rejects compressed requests.
- [x] **19, 20 · Persistence.** A 583-clip refresh needed one index write and zero OPFS body reads. Batch 32 physical deletes at a time. One hundred consecutive history updates shared one write. Keep durability barriers.

## Actor abstraction

Keep actor identity and state ownership independent of the execution host. Feature code uses typed domain ports. The composition root selects where actors run. Many actors may share a host. Preserve a single owner for each transaction or state transition that needs to be atomic.

### Contracts and ownership

- [x] **A01** Map current ownership in the [SQLite RPC protocol](../platform/sql/sql-client-sqlite-web-shared/src/rpc.ts), [owner queue](../platform/sql/sql-client-sqlite-web-shared/src/owner-queue.ts) and [sync port](../platform/sync-engine/sync-engine-client/src/sync-engine-port.ts). Identify reusable pieces before extracting code.
- [ ] **A02** Evaluate a thin TypeScript runtime against XState v5 (already used in [navigation](../product/spaces/spaces-client/src/play-navigation.ts)), Effect and worker RPC libraries. Record bundle cost, ordering, supervision, testability and adapter effort. Keep library types private. Use state machines where lifecycle complexity warrants them.
- [x] **A03** Define actor and reference contracts for typed commands, queries, replies, events, snapshot subscriptions and unsubscribe. Validate payloads and failures at runtime. Specify acknowledgement versus completion and cancellation semantics.
- [ ] **A04** Define stable addresses, per-session actor registries and generation IDs. Reject replies from previous instances and accounts. Inject clocks, IDs, storage and network ports.
- [x] **A05** Choose ownership for database transactions, sync, mutation uploads, subscriptions, pubsub, rooms, presence and simulation. Document which responsibilities stay together. Keep analysis, dictionaries, replay and telemetry independently schedulable.
- [ ] **A06** Introduce platform contracts, runtime, browser adapter and harness packages as needed. Keep product behavior in its own context. Expose SolidJS signals through a presentation adapter that disposes subscriptions with the view.
- [x] **A07** Enforce the [worker boundary](../platform/build/workspace-cli-harness/scripts/worker-boundary.ts) in client and shared production lint. See the work log for scope and tests.

### Runtime and hosts

- [x] **A08** Implement asynchronous local delivery with private state, ordered mailboxes and explicit behavior while a handler awaits I/O. Test reentrancy and avoid actor request cycles.
- [x] **A09** Build a deterministic host with a virtual clock, controlled delivery and structured cloning. Test the same protocol against local and real worker hosts.
- [x] **A10** Implement a dedicated worker host with startup handshake, version negotiation, correlated requests, timeouts, cancellation and cleanup. Register implementations locally by ID instead of sending functions.
- [x] **A11** Prove W07 in both hosts. Stream verdicts, cancel on navigation and compare outputs with the existing reviewer. Record bundle and latency measurements.
- [ ] **A12** Implement supervision for start, suspend, resume, stop and failure. Bound restart attempts, settle outstanding requests, restore state and resubscribe from a verified revision.
- [ ] **A13** Define overload behavior per message type. Preserve discrete inputs and committed order, persist writes, coalesce replaceable movement and presence, cancel stale searches, recover snapshot gaps and sample telemetry.
- [ ] **A14** Make retries safe across a crash after commit and before acknowledgement. Use durable mutation IDs and reconciliation. Test that a timeout never triggers a duplicate effect.
- [ ] **A15** Add actor inspection with queue depth, oldest message age, execution and delivery timing, dropped messages, errors and restarts. Redact payloads and bound diagnostic retention.
- [ ] **A16** Add shared hosting for compatible tabs and a dedicated host fallback with leader election. Test account isolation, tab handoff, reconnect, worker loss and database ownership.
- [ ] **A17** Prove the sync path W10 → W06 → W01 → W02 → W05 without routing full tables through the UI. Verify optimistic feedback, auth renewal, refusal and offline recovery. Review abstractions against both pilots before expanding.
- [x] **A18** Add lazy computation pools with device-aware limits, idle release and cancellation. Keep CPU-heavy jobs away from realtime and durable writes.
- [ ] **A19** Use actors for room and simulation lifecycle. Benchmark direct MessageChannel connections and transferable snapshot buffers for the frame path. Apply F06 before introducing shared memory.
- [ ] **A20** Run fault scenarios with delayed, duplicated and reordered network messages, slow consumers, partitions, ownership loss, cancellation races and crashes. Replay with a fixed seed and compare final state across hosts.
- [ ] **A21** Evaluate Bun and native adapters only for identified consumers. Treat any remote host as a separate authenticated trust boundary with explicit privacy and failure contracts.
- [ ] **A22** Retire legacy worker access incrementally as actors assume ownership. Remove obsolete lint permissions and add a negative test for each retired path.

### Lint scope

The package lint checks production client, shared and isomorphic sources. Only named adapters may use their listed low-level primitives. Existing browser coordination rules still apply. Tests, harnesses, tooling scripts and server code have separate policies. When introducing a host, grant only its transport file the required operations and test that adjacent modules remain blocked. Do not expose raw worker handles through domain contracts.

## Foundation

- [ ] **F01** Capture baseline traces for the [scenarios below](#verification) on constrained mobile hardware and desktop. Record build, device, runtime, refresh rate, dataset, run count and warm or cold state.
- [ ] **F02** Inventory web, Capacitor and native execution paths. Document worker support, browser ports, fallback behavior and which workloads already run outside the UI thread.
- [ ] **F03** Define typed messages for commands, results, failures and cancellation. Include request IDs, session identity, revision checks and recovery from a missed patch.
- [ ] **F04** Bound queues, coalesce superseded work and cancel stale jobs. Prioritize input, visible changes, active sync, hints, reviews, prefetch and maintenance in that order.
- [ ] **F05** Test lazy startup, reuse, idle shutdown, worker failure, account changes and tab handoff. Preserve durable writes and isolate users across restarts.
- [ ] **F06** Measure message size, cloning, transfer time, memory and startup cost. Use transferable buffers where ownership can move. Evaluate shared memory only after measuring a bottleneck and checking cross-origin isolation.
- [ ] **F07** Check bundle boundaries. Lazy-load engines and dictionaries in workers and verify the initial UI bundle does not also load their implementations.
- [ ] **F08** Add repeatable regression checks for frame timing, input latency, queue growth and correctness. Agree on device-specific budgets from F01.

### Ownership

Keep DOM access, accessibility, navigation, browser authentication, immediate input feedback and final composition on the UI thread. Never synchronously wait for a worker to draw a frame. Preserve one owner per transaction and a local fallback for unsupported hosts. See [browser contracts](BROWSER.md).

## Exceptional return

Prioritize these first. Move related steps together when that avoids copying results back through the UI.

- [x] **W01** Merge sync rows and reconcile results in the SQLite owner when available.
- [x] **W02** Replay pending mutations and rebase in the same SQLite transaction.
- [ ] **W03** Run bot search and game engine evaluation for local opponents.
- [x] **W04** Calculate local query result hashes near SQLite.
- [x] **W05** Compare watched SQL results and publish only changed rows.
- [x] **W06** Fetch sync responses, parse payloads and validate them before merging.
- [ ] **W07** Review completed games and stream move grades and alternative lines.
- [x] **W08** Load and verify Word Tiles dictionaries and build reusable trie indexes.
- [ ] **W09** Decode WebSocket messages and route pubsub events to subscribers.
- [x] **W10** Batch, size, serialize and encode outgoing query requests.
- [ ] **W11** Reconcile active subscriptions and apply refresh responses.
- [ ] **W12** Run fixed-step realtime physics and game simulation.
- [x] **W13** Predict state, roll back late inputs and resimulate affected ticks.
- [ ] **W14** Send queued mutations and schedule retries without duplicating writes.
- [x] **W15** Stream compressed catalogue imports through decompression, header checks and upload.

## Very high return

Schedule after the relevant worker boundary is in place.

- [x] **W16** Apply committed match and space events in sequence.
- [x] **W17** Restore large registered room histories in the live actor.
- [x] **W18** Reconcile deterministic pending room commands after acceptance or rejection.
- [x] **W19** Decode realtime snapshots and reject stale epochs.
- [ ] **W20** Sequence and transmit player inputs while preserving capture timestamps.
- [x] **W21** Schedule and encode spectator frames independently of rendering in Pong and Light Cycles. Track device timing under V11.
- [x] **W22** Reconstruct historical games from stored moves.
- [ ] **W23** Index historical positions and group matching continuations.
- [x] **W24** Derive push topics from held rows and update affected subscriptions.
- [ ] **W25** Partition and publish optimistic changes to peer subscribers.
- [ ] **W26** Validate sync caches, detect drift and recover missing data.
- [x] **W27** Coordinate local schema migrations during startup.
- [x] **W28** Repair local schemas and rebuild disposable caches in one transaction.
- [x] **W29** Parse chess PGN, validate moves and construct annotated variations.
- [ ] **W30** Solve puzzles and generate candidate solutions.
- [ ] **W31** Compute on-demand hints and cancel them when the position changes.
- [x] **W32** Filter local players in SQLite. [Rank and moderate](../product/search/local-profiles-client/tests/profile-ranking.test.ts) batches of 64 or more in an actor.
- [ ] **W33** Transform batches of stored games into history records.
- [x] **W34** Prepare feedback attachments and metadata.
- [x] **W35** Prepare large account exports and incremental PGN exports.

## High return

Bundle with related work when representative traces show a benefit.

- [ ] **W36** Generate expensive legal move sets and cache them by position.
- [ ] **W37** Evaluate board features used by game assistance.
- [x] **W38** Detect Sokoban deadlocks after pushes.
- [x] **W39** Calculate Quoridor routes and evaluate candidate walls.
- [x] **W40** Calculate Battleship placement probabilities and target density.
- [x] **W41** Score alternative Word Tiles plays and exchanges.
- [x] **W42** Decode Light Cycles positions and prepare trail data.
- [x] **W43** Generate replay checkpoints for long games.
- [x] **W44** Reconstruct replay state on seek and discard superseded requests.
- [ ] **W45** Calculate rating history and chart data.
- [x] **W46** Aggregate turn times and clock trends.
- [ ] **W47** Compute player performance summaries across games.
- [ ] **W48** Generate practice recommendations from reviews.
- [ ] **W49** Build spaced repetition queues from saved variations.
- [ ] **W50** Calculate tournament standings and tie breaks.
- [ ] **W51** Filter and sort large puzzle catalogues.
- [ ] **W52** Aggregate puzzle pack progress and library summaries.
- [ ] **W53** Plan puzzle content subscriptions and preloads.
- [ ] **W54** Validate large batches of locally authored puzzle content.
- [ ] **W55** Compare and serialize large drafts during autosave.
- [ ] **W56** Manage offline blob staging, upload progress and retries.
- [x] **W57** Decode and convert large attachment payloads.
- [x] **W58** Prune stale audio cache entries.
- [ ] **W59** Serialize large local storage batches where the storage API permits.
- [ ] **W60** Verify integrity of bulk data during ingestion or recovery.

## Medium return

Require evidence of a user-visible cost before scheduling. Prefer reducing or eliminating work first.

- [ ] **W61** Aggregate presence changes for large spaces.
- [x] **W62** Rank large friend lists by activity.
- [x] **W63** Group online players and coalesce frequent changes.
- [x] **W64** Maintain indexes for locally cached profiles.
- [x] **W65** Normalize large search result sets.
- [ ] **W66** Fuzzy-match large command palette registries.
- [ ] **W67** Process complex local matchmaking candidate sets.
- [ ] **W68** Reconcile frequent optimistic matchmaking updates.
- [ ] **W69** Aggregate leaderboard data for large competitions.
- [ ] **W70** Group and deduplicate notification batches.
- [ ] **W71** Transform high-volume activity feeds.
- [x] **W72** Serialize telemetry batches after browser-side collection.
- [ ] **W73** Compress large telemetry payloads when supported.
- [x] **W74** Buffer and filter high-volume diagnostic logs.
- [ ] **W75** Check redaction across providers. Report assembly now reuses measured values.
- [x] **W76** Process multiple bug report attachments.
- [ ] **W77** Post-process screenshots after privacy masking and DOM capture.
- [x] **W78** Resize and encode feedback images where supported.
- [ ] **W79** Transform captured video frames where browser support permits.
- [ ] **W80** Calculate speech animation envelopes from decoded samples.
- [ ] **W81** Generate waveform data for long audio clips.
- [x] **W82** Maintain large audio caches.
- [ ] **W83** Decode and transform large assets.
- [ ] **W84** Prepare bulk localization data for large catalogs.
- [ ] **W85** Warm caches during idle periods with cancellation on user activity.
- [ ] **W86** Normalize prefetched data before navigation.
- [ ] **W87** Prepare large clipboard exports while retaining browser-required UI access.
- [ ] **W88** Process large developer console JSON payloads.
- [ ] **W89** Format large developer console SQL result sets.
- [ ] **W90** Filter high-volume developer console log streams.

## Low return

Default to keeping these on the main thread. Revisit only when a trace implicates the specific operation. No action is required to complete the higher tiers.

- [ ] **W91** Small array sorts.
- [ ] **W92** Small list filters.
- [ ] **W93** Basic score calculations.
- [ ] **W94** Ordinary turn-based move validation.
- [ ] **W95** Board coordinate calculations and hit testing.
- [ ] **W96** Small cached position decodes.
- [ ] **W97** Simple game clock calculations.
- [ ] **W98** Countdown timers.
- [ ] **W99** Small settings writes.
- [ ] **W100** Small JSON payloads.
- [ ] **W101** Simple form validation.
- [ ] **W102** Basic text formatting.
- [ ] **W103** Date and time formatting with cached formatters.
- [ ] **W104** Individual permission checks.
- [ ] **W105** Navigation decisions.
- [ ] **W106** Small SolidJS reactive selectors.
- [ ] **W107** Individual toast preparation.
- [ ] **W108** Theme calculations.
- [ ] **W109** Individual sound playback decisions.
- [ ] **W110** Simple UI state machines.
- [x] **W111** Cache dense Numberlink backgrounds in a drawing actor. Keep active strokes local.

## Verification

Use [frame observations](../platform/observability/observability-client/src/experience-frames.ts), [interaction timing](../platform/observability/observability-client/src/interaction-timing.ts) and [simulation telemetry](../product/play/game-session-shared/src/simulation-telemetry.ts). Compare the same scenario and dataset before and after. Report total completion time, main-thread CPU, worker queue delay, bytes copied, peak memory and frame timing. Separate network wait from CPU time.

[Budget tests](../product/play/game-session-shared/tests/simulation-budget.test.ts) check threshold arithmetic at 60, 90 and 120 Hz. Callback time excludes subsequent reactive work and paint. Input-to-render samples end at presentation. Refresh losses are inferred. Validate actual device targets under F01.

| Measure | Initial target |
|---|---|
| Main-thread application work per gameplay frame | p95 under 2 ms and p99 under 4 ms |
| Synchronous actor delivery | p95 under 1 ms |
| Main-thread sync work | Under 2 ms per task, with bulk payload handling outside the UI |
| Gameplay tasks of 50 ms or longer | Zero attributable to the migrated workload in controlled runs |
| Input-to-render latency | p95 under 25 ms |
| Dropped frames | Under 0.1% during controlled gameplay |
| Interaction to Next Paint | Field p75 under 100 ms where supported |
| Background analysis, queues and rendering | No heavy UI-thread search, unbounded queues or synchronous waits for workers |

### Regression coverage

Check each scenario once repeatable coverage exists. Link the test in the work log. Rerun affected scenarios on future changes following the [regression guide](EXPLORATORY_AND_REGRESSION_TESTING.md).

- [ ] **V01** Play Pong during a large sync and compare input latency and frame times.
- [ ] **V02** Play Light Cycles through delayed and reordered updates. Verify final state against deterministic replay.
- [ ] **V03** Navigate during chess analysis. Verify cancellation and absence of stale verdicts.
- [ ] **V04** Type during reconnect and verify input responsiveness and ordering.
- [ ] **V05** Open Word Tiles with a cold dictionary and verify first lookup, repeat lookup and memory use.
- [x] **V06** Import a large compressed catalogue, then test cancellation and malformed input.
- [x] **V07** Scrub a long replay rapidly and verify the final requested position.
- [ ] **V08** Restore offline mutations through reconnect, including a refusal. Check durable state and duplicate effects.
- [ ] **V09** Open multiple tabs, close the upload owner and verify handoff without duplicate submissions.
- [ ] **V10** Background and resume during a game. Verify clocks, subscription recovery and authoritative state.
- [ ] **V11** Repeat representative workloads on constrained mobile hardware and check the fallback when workers are unavailable.
- [ ] **V12** Terminate a worker during a write, restart and verify recovery. Switch accounts and check that stale messages cannot cross sessions.

## Work log

Latest results appear under [frame headroom](#frame-headroom). Earlier work by Codex on 2026-12-25 is grouped below. Reopen on regressions and record the owner, date, evidence and next action.

| IDs | Decision and evidence | Open verification |
|---|---|---|
| A01–A18 | [Runtime, ownership and lint](CLIENT_WORKER_EVIDENCE.md#execution-and-ownership) | Supervision, restarts and tab handoff |
| W01–W06, W09–W14, W16–W21, W24–W28 | [Sync and realtime](CLIENT_WORKER_EVIDENCE.md#sync-and-realtime) | OPFS, reconnect, frame pacing and ownership loss |
| W03, W07–W08, W15, W22–W23, W29–W49, W61–W65, W76–W82, W111 | [Computation and data](CLIENT_WORKER_EVIDENCE.md#computation-and-data) | Cold loads, other games and mobile graphics |
| F01 | Open | Capture Pong with and without a large sync on the same device. |
