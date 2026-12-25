# Client worker checklist

Keep input and rendering responsive during sync, gameplay, analysis and imports. Start with **F01** and **A01**. The 110 ranked candidates below are estimates from source review. Some describe future features. Confirm the path runs on the target client before scheduling a migration.

[Actors](#actor-abstraction) · [Foundation](#foundation) · [1–15](#exceptional-return) · [16–35](#very-high-return) · [36–60](#high-return) · [61–90](#medium-return) · [91–110](#low-return) · [Verification](#verification) · [Work log](#work-log)

## Tracking progress

- Keep IDs stable as priorities change. Add new candidates after W110 with a fresh ID. Use the checkboxes as the source of truth.
- Claim an item in the [work log](#work-log) with an owner, date, status and next action. One row can cover several IDs. Record blockers or a reason to revisit deferred work.
- Check an item when its decision is verified. Record **moved**, **optimized in place**, **kept on main** or **already covered**, with a change or decision link and evidence. Leave deferred work unchecked. Reopen a decision if a regression changes the evidence.
- For a migration, link the relevant tests and before/after measurements in the same change. Update the log when a PR lands or the decision changes. Never include raw player data, tokens or private traces.

## Delivery order

Rank estimates potential return. Delivery order accounts for dependencies. Start with a narrow end-to-end case in each area before broadening it.

| Order | Work area | First deliverable |
|---|---|---|
| 1 | Runtime and measurement | F01–F08 and A01–A10 for the first actor host |
| 2 | Game computation | A11 and W07 review of a completed game, then W03, W08 and W31 |
| 3 | Sync and transport | A12–A17. Trace W10 → W06 → W01 → W02 through a reconnect |
| 4 | Reactive queries | W04 and W05 with one changed row in a large result |
| 5 | Realtime games | W12, W13, W19 and W20 in Pong, then Light Cycles |
| 6 | Room recovery | W16–W18 across disconnect and rejoin |
| 7 | History, replay and imports | W15, W22, W23, W29 and W43–W44 |
| 8 | Media and maintenance | Profile W56–W60 and W72–W83 during play |
| 9 | Remaining work | Prioritize by measured stalls, frequency and migration cost |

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

### Ownership and starting points

Keep DOM access, input capture, accessibility, navigation, browser-only authentication, immediate feedback, visual interpolation and rendering on the UI thread. Never synchronously wait for a worker to draw a frame.

| Area | Starting points | Boundary to preserve |
|---|---|---|
| Runtime | [Browser contracts](BROWSER.md), [worker adapters](../platform/system/browser-client/src/web-tab-workers.ts) | Use browser ports and check actual support on each host. |
| Sync | [App wiring](../product/app-shell/app-env-client/src/create-local-sync-engine.ts), [SQLite transport](../platform/sql/sql-client-sqlite-web-client/src/shared-worker-transport.ts), [merge](../platform/sync-engine/sync-engine-client/src/merge.ts), [HTTP](../platform/sync-engine/sync-engine-client/src/sync-http-client.ts) | Web SQLite already uses workers. Compare colocation with a separate coordinator. Preserve single upload ownership, auth refresh and transaction order. |
| Queries | [Scope hashing](../platform/sync-engine/sync-engine-client/src/local-scope-hash.ts), [SQL watches](../platform/sync-engine/sync-engine-client/src/sql-watch.ts), [push topics](../platform/sync-engine/sync-engine-client/src/attach-push-held-rows.ts) | Keep bulky rows near storage. Publish versioned patches and preserve unchanged UI row identities. |
| Realtime | [Replica](../product/play/game-simulation-shared/src/simulation-replica.ts), [rollback](../product/play/game-simulation-shared/src/rollback-timeline.ts), [room core](../platform/room/room-client/src/room-client-core.ts) | Isolate simulation from bulk sync and search. Render the latest complete state and preserve deterministic replay. |
| Compute | [Reviews](../product/play/game-session-client/src/use-companion-reading.ts), [lexicon](../product/games/word-tiles/word-tiles-shared/src/word-tiles-lexicon.ts), [PGN](../product/games/chess/chess-study-client/src/study-pgn.ts), [catalogue stream](../product/play/game-puzzle-client/src/catalogue-source-stream.ts) | Reuse lazy workers across jobs. Stream progress, discard stale results and release unused indexes under memory pressure. |

## Exceptional return

Prioritize these first. Move related steps together when that avoids copying results back through the UI.

- [ ] **W01** Merge incoming sync rows and reconcile the local database.
- [ ] **W02** Replay pending mutations and rebase optimistic state after merges.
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

- [ ] **W16** Apply committed room events in sequence.
- [ ] **W17** Restore room snapshots and persisted event histories.
- [ ] **W18** Reconcile pending room commands after acceptance or rejection.
- [ ] **W19** Decode realtime snapshots and reject stale epochs.
- [ ] **W20** Sequence and transmit player inputs while preserving capture timestamps.
- [ ] **W21** [Pong and Light Cycles](CLIENT_WORKER_EVIDENCE.md#sync-and-realtime) interpolate in the actor. Decouple sample requests from rendering and measure spectator frame pacing on devices.
- [ ] **W22** Reconstruct historical games from stored moves.
- [ ] **W23** Index historical positions and group matching continuations.
- [ ] **W24** Derive push topics from held rows and update affected subscriptions.
- [ ] **W25** Partition and publish optimistic changes to peer subscribers.
- [ ] **W26** Validate sync caches, detect drift and recover missing data.
- [ ] **W27** Coordinate local schema migrations during startup.
- [ ] **W28** Recover local databases and rebuild disposable caches safely.
- [x] **W29** Parse chess PGN, validate moves and construct annotated variations.
- [ ] **W30** Solve puzzles and generate candidate solutions.
- [ ] **W31** Compute on-demand hints and cancel them when the position changes.
- [x] **W32** Filter local player candidates in SQLite and rank remaining matches.
- [ ] **W33** Transform batches of stored games into history records.
- [ ] **W34** Prepare attachment batches and associated metadata.
- [ ] **W35** Generate large data exports incrementally.

## High return

Bundle with related work when representative traces show a benefit.

- [ ] **W36** Generate expensive legal move sets and cache them by position.
- [ ] **W37** Evaluate board features used by game assistance.
- [x] **W38** Detect Sokoban deadlocks after pushes.
- [x] **W39** Calculate Quoridor routes and evaluate candidate walls.
- [x] **W40** Calculate Battleship placement probabilities and target density.
- [x] **W41** Score alternative Word Tiles plays and exchanges.
- [ ] **W42** Decode Light Cycles positions and prepare trail data.
- [x] **W43** Generate replay checkpoints for long games.
- [ ] **W44** Reconstruct replay state on seek and discard superseded requests.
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
- [ ] **W57** Decode and convert large attachment payloads.
- [ ] **W58** Apply retention policies and prune stale cache entries.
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
- [ ] **W72** Serialize telemetry batches after browser-side collection.
- [ ] **W73** Compress large telemetry payloads when supported.
- [ ] **W74** Buffer and filter high-volume diagnostic logs.
- [ ] **W75** Assemble diagnostic reports with sensitive data removed.
- [x] **W76** Process multiple bug report attachments.
- [ ] **W77** Post-process screenshots after privacy masking and DOM capture.
- [ ] **W78** Resize and compress uploaded images.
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

## Verification

Use [frame observations](../platform/observability/observability-client/src/experience-frames.ts), [interaction timing](../platform/observability/observability-client/src/interaction-timing.ts) and [simulation telemetry](../product/play/game-session-shared/src/simulation-telemetry.ts). Compare the same scenario and dataset before and after. Report total completion time, main-thread CPU, worker queue delay, bytes copied, peak memory and frame timing. Separate network wait from CPU time.

These are proposed profiling targets pending F01. Record the actual result and any tradeoff in the work log.

| Measure | Initial target |
|---|---|
| Main-thread application work per gameplay frame | p95 under 4 ms and p99 under 8 ms |
| Main-thread sync work | Under 2 ms per task, with bulk payload handling outside the UI |
| Gameplay tasks of 50 ms or longer | Zero attributable to the migrated workload in controlled runs |
| Input-to-render latency | Less than 2 ms regression at p95 |
| Dropped frames | Under 1% during controlled gameplay |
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
- [ ] **V07** Scrub a long replay rapidly and verify the final requested position.
- [ ] **V08** Restore offline mutations through reconnect, including a refusal. Check durable state and duplicate effects.
- [ ] **V09** Open multiple tabs, close the upload owner and verify handoff without duplicate submissions.
- [ ] **V10** Background and resume during a game. Verify clocks, subscription recovery and authoritative state.
- [ ] **V11** Repeat representative workloads on constrained mobile hardware and check the fallback when workers are unavailable.
- [ ] **V12** Terminate a worker during a write, restart and verify recovery. Switch accounts and check that stale messages cannot cross sessions.

## Work log

Add the latest update first. Use one row per change or decision and link durable evidence. For a retained main-thread path, record the measured cost and the condition that would justify another look.

| Date | IDs | Owner | Status or decision | Change, tests and measurements | Next action or blocker |
|---|---|---|---|---|---|
| 2026-12-25 | A11, W13 | Codex | Moved | [Chess parity](CLIENT_WORKER_EVIDENCE.md#computation-and-data), 475,817-byte worker chunk (75,453 gzip). [Pong](CLIENT_WORKER_EVIDENCE.md#sync-and-realtime) matched local output for 100 repeated snapshots. Median dispatch 0.002 ms, round trip 0.028 ms, inline 0.003 ms. | Measure real frame pacing on devices. |
| 2026-12-25 | W06, W14 | Codex | Warm browser requests moved | [Dispatch and fallback](CLIENT_WORKER_EVIDENCE.md#sync-and-realtime) | Retry timing and upload ownership remain with sync. |
| 2026-12-25 | A15, W02, W06, W11 | Codex | Partial | [Actor inspection](CLIENT_WORKER_EVIDENCE.md#execution-and-ownership) and [sync measurements](CLIENT_WORKER_EVIDENCE.md#sync-and-realtime) | Profile the complete transaction and verify browser frame impact. |
| 2026-12-25 | W08, W32, W41, W61–W65 | Codex | Moved dictionary work and optimized local search and grouping | [Tests and profiles](CLIENT_WORKER_EVIDENCE.md#computation-and-data) | Measure cold dictionaries and uncapped pickers. |
| 2026-12-25 | A01, A03, A05, A08–A10, A18 | Codex | Implemented | [Ownership, protocol and tests](CLIENT_WORKER_EVIDENCE.md#execution-and-ownership) | Profile cold startup and recovery on devices. |
| 2026-12-25 | W01–W06, W09–W14, W16–W20, W24–W25 | Codex | Partial | [Sync and realtime results](CLIENT_WORKER_EVIDENCE.md#sync-and-realtime) | Verify frame times, ownership loss and reconnect. |
| 2026-12-25 | W03, W07, W15, W22–W23, W29–W31, W33–W35, W38–W40, W43, W45–W49, W76–W77, W80, W82, V06 | Codex | Moved or optimized in place where measured | [Compute tests and costs](CLIENT_WORKER_EVIDENCE.md#computation-and-data) | Profile other games and cold loads. |
| 2026-12-25 | A07 | Codex | Implemented | [Rule](../platform/build/workspace-cli-harness/scripts/worker-boundary.ts) and [boundary tests](../platform/build/workspace-cli-harness/scripts/browser-boundary.test.ts) | Remove legacy permissions with A22. |
| — | F01 | Unassigned | Open | Baseline pending | Capture a Pong trace with and without a large sync on the same device. |
