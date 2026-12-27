# Client worker checklist

Protect input and rendering during sync, play and imports.

[Latest pass](#frame-headroom) · [Actors](#actor-abstraction) · [Foundation](#foundation) · [1–15](#exceptional-return) · [16–35](#very-high-return) · [36–60](#high-return) · [61–90](#medium-return) · [91–111](#low-return) · [Verification](#verification) · [Work log](#work-log)

## Tracking progress

Keep IDs stable. Record owner, date, evidence and next action. Reopen regressions.

## Frame headroom

Codex · 2026-12-25 · Local Bun measurements exclude paint unless stated. [Earlier work](CLIENT_WORKER_EVIDENCE.md). Device traces remain open under F01 and V11.

### Burst handling

- [x] **W131.** [Archive actor](../product/play/game-session-client/tests/archive-search.test.tsx) indexes changes during text search across 512+ games. Cancel stale searches. Reuse identical results. With 5,000 matches under simulated 120 Hz input, warm medians were 18–20 ms elapsed, cold 402–437 ms.
- [x] **W132.** [Group profiles](../product/play/game-session-client/tests/history-profile-subscriptions.test.tsx). Across 40 replies and 5,000 games, six-ply search fell from 88.35 to 3.7–6.3 ms cumulative without workers or paint.
- [x] **W133.** [Slice jobs](../platform/std/clock-shared/tests/frame-work.test.ts) at 60/90/120 Hz. Measure callbacks and microtasks separately. Single steps can still overrun.
- [x] **W134.** Reuse cards, decode packs once and defer previews. One credit change across 200 packs fell from 7.8 to 0.05 ms.
- [x] **W135.** SQLite or the fallback actor validates deep histories. For 32 × 1,000 moves, library JSON shrank from 724,813 to 3,341 bytes. Open attempts keep full histories.
- [x] **W136.** Cap portraits at 48 including pending cancellations. Pace local draws.
- [x] **W137.** Six concurrent sync POSTs per warm actor.
- [x] **W138.** Reuse SQL pages. Comparing 5,000 cloned nested rows fell from 5.05 to 0.96 ms.
- [x] **W139.** Drain stalled rooms in 16-frame or 1 ms batches.
- [x] **W140.** Coalesce drag previews. Refresh bounds on scroll.
- [x] **W141.** Reuse dense grid bitmaps across active strokes.
- [x] **W142.** Retire idle workers after 2 s under pressure.
- [x] **W143.** [Check saved voice lines](../platform/tts/tts-client/tests/companion-check.test.ts) after startup in a quiet foreground. For 583 lines, one listing and stored keys replace 583 hashes and file lookups. Progress reports fell from 585 to 2. Main-thread time in Chromium at 4× CPU fell from 131–290 to 46–74 ms saved and 111–195 to 11–27 ms empty. No worker needed.

### Shared frame budget

- [x] **W122.** [Panes and replies](../product/app-shell/app-actors-client/tests/actor-delivery.test.ts) share 6% of a frame or 24 jobs, halved time and six jobs under pressure. Resume after 80 ms if suspended.
- [x] **W123.** [Pace hydration](../platform/sync-engine/sync-engine-client/tests/solid-bindings.test.tsx) except access loss, navigation, writes and live controls.
- [x] **W124.** W132 reduced 1,000 watches to 8. Setup fell from 5.83 to 1.28 ms median over 11 runs excluding SQL. Dates and ratings skip names and moves.
- [x] **W125.** [Practice](../product/play/game-session-client/tests/notebook-queue.test.ts) with 5,000 empty notebooks cut warm reads from 5,000 to 16 and time from 40.99 to 3.33 ms median over 17 Bun runs. Cold build took 58.43 ms with 111 yields.
- [x] **W126.** [History](../product/play/game-session-client/tests/history-pagination.test.ts) uses stable 100-row pages with one lookahead. Restrict private data to loaded IDs and owner.
- [x] **W127.** [Share and cancel pooled SVG](../product/profile/profile-client/tests/avatar-actor.test.ts) requests.
- [x] **W128.** [Sleep paused games](../product/play/game-session-client/tests/simulation-presentation-wake.test.ts). Spectators keep interpolating.
- [x] **W129.** [Puzzle plans](../product/play/game-puzzle-client/tests/content-plan-memo.test.ts) reuse requests and up to 256 decoded packs. Iterate daily choices lazily.
- [x] **W130.** [Frame sampling](../product/app-shell/app-root-client/tests/wall-perf-sampler.test.ts) adapts to 60/90/120 Hz, excludes hidden time and counts visible freezes.

### Interaction pass

- [x] **W112.** [Hidden lists](../platform/ui/ui-client/tests/kept-screen-resources.test.tsx) skipped 50 reads and 10,000 key lookups. All 939 game scenarios passed.
- [x] **W113.** [Coalesce reads](../platform/std/clock-client/tests/display-refresh.test.tsx). W122 replaces separate budgets.
- [x] **W114.** [Pause preloads](../platform/std/clock-shared/tests/foreground-work.test.ts) during startup, input, hidden pages, simulation and slow frames. Limit new pool work to one slot.
- [x] **W115.** [Picker](../platform/ui/ui-semantic-client/tests/portrait-choice.test.tsx) refresh for 10,000 unchanged entries fell from 7.5 to under 0.01 ms closed and 13.6 to 0.2–0.4 ms open.
- [x] **W116 · Sync.** [Blobs from 16 KiB](../platform/sync-engine/sync-engine-client/tests/sync-entity-payload.test.ts) cut UI clone and validation for 4,096 rows from 3.43 to 0.04 ms median in 30 V8 runs. SQLite revalidation added 0.65 ms.
- [x] **W117 · History.** [One edit](../product/play/game-session-client/tests/history-projection.test.tsx) across 5,000 games of 100 moves fell from 25.3 to 2.9 ms. [Scanning 100 games](../product/play/game-session-client/tests/history-explorer.test.tsx) fell from 48.7 to 1.04 ms in Quoridor, 13.8 to 0.39 in Connect Four and 0.76 to 0.26 in chess.
- [x] **W118.** [Indexing](../product/play/game-session-client/tests/history-index.test.tsx) 500,000 moves took 66 ms inline, 3.83 ms to dispatch and collect plus 1.58 ms to search, 20.9 ms elapsed in ten warm Bun runs.
- [x] **W119.** Duplicate board removal cut bytes 16–28% for Pong and 58–79% for Light Cycles across 1,200 frames with six matching hashes. [Virtual tests](../product/app-shell/app-shell-harness/tests/responsiveness-during-sync.test.ts) cover input during a 500-request sync and reconnect.
- [x] **W120.** Pong and Light Cycles each accepted 21 snapshots and published 65 positions during 509–552 SQLite WASM refreshes.
- [x] **W121.** Local day comparison across 5,000 games cut the first month filter from 14.82 to 1.34 ms median over 15 Bun runs. Repeats took 0.16 ms. Excludes profiles and rendering.

### Earlier measurements

- [x] **1, 8, 15 · Sync.** [Membership indexing](../product/spaces/spaces-shared/tests/profile-foreign-topics.test.ts) cut refresh work from 121 to 0.6 ms and a 4,096-row request from 151,553 to 41 bytes. Startup requests fell from 16 to three, repair from 34 to three.
- [x] **2, 11 · Layout.** Chromium layouts fell from 60 to 20 for 20 title changes. Windowing mounted under 20 games or tournaments and under 30 puzzles. Ten of 164 browser checks failed on both revisions.
- [x] **3–7, 13, 14 · Play and SQL.** Streaming removed steady UI encodes. Immediate control previews stay local. A hundred updates in a 256-member space shrank from 968,896 to 98,025 bytes. Restoring 512 entries and one queued command needed one UI reduction. One mapped update among 5,000 rows fell from 152 to 19 µs.
- [x] **9, 10, 12, 18 · Hosting and replay.** Lazy hosts overlap simulation startup with reads. [Five hundred seeks](../product/play/game-session-client/tests/session-replay.test.tsx) needed two requests or none with checkpoints. Local replay yields after eight games or 2 ms.
- [x] **16, 17 · Media and diagnostics.** Chrome median main task fell from 53.4 to 2.2 ms for a 4,096 × 3,072 JPEG and 24.7 to 4.7 ms for a 4.4M-character export. A bounded ring cut 10,000 events from 30.6 to 0.65 ms. Offload batches of 32 spans or more.
- [x] **19, 20 · Persistence.** A 583-clip refresh needed one index write and zero OPFS body reads. Batch 32 deletes. 100 history updates shared one write. Keep durability barriers.

## Actor abstraction

Use typed ports. Select hosts at the composition root and retain one owner per atomic transition.

### Contracts and ownership

- [x] **A01** Map the [SQLite protocol](../platform/sql/sql-client-sqlite-web-shared/src/rpc.ts), [owner queue](../platform/sql/sql-client-sqlite-web-shared/src/owner-queue.ts) and [sync port](../platform/sync-engine/sync-engine-client/src/sync-engine-port.ts) before extraction.
- [ ] **A02** Compare the TypeScript runtime with [XState](../product/spaces/spaces-client/src/play-navigation.ts), Effect and RPC libraries on size, ordering, supervision, testing and adapter effort. Keep library types private.
- [x] **A03** Type commands, queries, replies, events and subscriptions. Validate payloads and failures. Define acknowledgement, completion, cancellation and unsubscribe.
- [ ] **A04** Scope actor addresses and generations to sessions. Reject stale replies. Inject clocks, IDs, storage and networking.
- [x] **A05** Assign transactions, sync, uploads, pubsub, presence, rooms and simulation. Schedule analysis, dictionaries, replay and telemetry independently.
- [ ] **A06** Separate platform ports, runtime, adapters and harness from product behavior. Dispose Solid subscriptions with the view.
- [x] **A07** Enforce the [worker boundary](../platform/build/workspace-cli-harness/scripts/worker-boundary.ts) in client and shared production lint. See the work log for scope and tests.

### Runtime and hosts

- [x] **A08** Deliver locally through ordered asynchronous mailboxes. Test reentrancy during I/O and avoid request cycles.
- [x] **A09** Compare deterministic local delivery and structured cloning against real workers.
- [x] **A10** Use registered IDs, versioned startup, correlation, deadlines, cancellation and cleanup.
- [x] **A11** Prove W07 in both hosts. Check verdict parity, streaming, navigation cancellation, latency and bundle size.
- [ ] **A12** Supervise start, suspension, recovery and failure. Limit retries, settle requests and resume at a verified revision.
- [ ] **A13** Preserve inputs, commits and writes. Coalesce movement and presence, cancel stale searches, recover gaps and sample telemetry.
- [ ] **A14** Reconcile durable mutation IDs across a crash between commit and acknowledgement. Test duplicate prevention.
- [ ] **A15** Inspect queue depth, age, execution, delivery, drops, errors and restarts. Bound retention and redact payloads.
- [ ] **A16** Test shared hosting and leader election across accounts, tab handoff, reconnect, worker loss and database ownership.
- [ ] **A17** Verify W10 → W06 → W01 → W02 → W05 through offline recovery, refusals, auth renewal and optimistic feedback. W116 covers bulk tables.
- [x] **A18** Pool lazy work by device capacity. Support idle release and cancellation. Isolate realtime and writes.
- [ ] **A19** Benchmark direct channels and transferable frames for room and simulation actors. Check F06 before shared memory.
- [ ] **A20** Replay seeded delays, duplication, reordering, slow consumers, partitions, ownership loss, cancellation and crashes across hosts.
- [ ] **A21** Evaluate native adapters for named consumers. Require authentication, privacy and failure contracts for remote hosts.
- [ ] **A22** Remove obsolete worker permissions as actors take over. Test each ban.

### Lint scope

Production client, shared and isomorphic code keeps worker operations inside named adapters. Test adjacent modules for forbidden access. Keep raw handles private. Browser coordination, tests, tools and servers retain their own rules.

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

- [x] **W16** Apply committed match and space events in sequence.
- [x] **W17** Restore large registered room histories in the live actor.
- [x] **W18** Reconcile deterministic pending room commands after acceptance or rejection.
- [x] **W19** Decode realtime snapshots and reject stale epochs.
- [ ] **W20** Sequence and transmit player inputs while preserving capture timestamps.
- [x] **W21** Schedule and encode spectator frames independently of rendering in Pong and Light Cycles. Track device timing under V11.
- [x] **W22** Reconstruct historical games from stored moves.
- [x] **W23** Index historical positions and group matching continuations.
- [x] **W24** Derive push topics from held rows and update affected subscriptions.
- [ ] **W25** Partition and publish optimistic changes to peer subscribers.
- [ ] **W26** Validate sync caches, detect drift and recover missing data.
- [x] **W27** Coordinate local schema migrations during startup.
- [x] **W28** Repair local schemas and rebuild disposable caches in one transaction.
- [x] **W29** Parse chess PGN, validate moves and construct annotated variations.
- [ ] **W30** Solve puzzles and generate candidate solutions.
- [ ] **W31** Compute on-demand hints and cancel them when the position changes.
- [x] **W32** Filter local players in SQLite. [Rank and moderate](../product/search/local-profiles-client/tests/profile-ranking.test.ts) batches of 64 or more in an actor.
- [x] **W33** Transform batches of stored games into history records.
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
- [x] **W55** Compare the four draft fields directly. Serialize only for persistence.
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
- [x] **W85** Gate prewarming on foreground activity and cancel on disposal.
- [ ] **W86** Normalize prefetched data before navigation.
- [ ] **W87** Prepare large clipboard exports while retaining browser-required UI access.
- [ ] **W88** Process large developer console JSON payloads.
- [ ] **W89** Format large developer console SQL result sets.
- [ ] **W90** Filter high-volume developer console log streams.

## Low return

Keep local unless a trace shows a bottleneck.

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

Use [frames](../platform/observability/observability-client/src/experience-frames.ts), [interaction timing](../platform/observability/observability-client/src/interaction-timing.ts) and [simulation telemetry](../product/play/game-session-shared/src/simulation-telemetry.ts). Compare identical workloads. Separate elapsed time, UI CPU, network wait, queue delay, copied bytes, peak memory and frame timing.

[Budget tests](../product/play/game-session-shared/tests/simulation-budget.test.ts) check threshold arithmetic at 60, 90 and 120 Hz. Simulation callback timing excludes later reactive work and paint. Input-to-render samples end at presentation. Refresh losses are inferred. Validate actual device targets under F01.

| Measure | Initial target |
|---|---|
| Main-thread application work per gameplay frame | p95 under 2 ms and p99 under 4 ms |
| Input handlers and display updates | Each p95 under 1 ms |
| Background jobs including checkpoints | p95 under 0.5 ms |
| Main-thread sync work | Under 2 ms per task, with bulk payload handling outside the UI |
| Gameplay tasks of 50 ms or longer | Zero attributable to the migrated workload in controlled runs |
| Input-to-render latency | p95 under 25 ms |
| Dropped frames | Under 0.1% during controlled gameplay |
| Interaction to Next Paint | Controlled p95 under 50 ms, field p75 under 100 ms |
| Background analysis, queues and rendering | No heavy UI-thread search, unbounded queues or synchronous waits for workers |

### Regression coverage

Link repeatable tests and follow the [regression guide](EXPLORATORY_AND_REGRESSION_TESTING.md).

- [ ] **V01** Repeat W119 on physical hardware and compare input latency and frame times.
- [ ] **V02** Play Light Cycles through delayed and reordered updates. Verify final state against deterministic replay.
- [ ] **V03** Navigate during chess analysis. Verify cancellation and absence of stale verdicts.
- [x] **V04** Type during reconnect and verify input responsiveness and ordering.
- [ ] **V05** Open Word Tiles with a cold dictionary and verify first lookup, repeat lookup and memory use.
- [x] **V06** Import a large compressed catalogue, then test cancellation and malformed input.
- [x] **V07** Scrub a long replay rapidly and verify the final requested position.
- [ ] **V08** Restore offline mutations through reconnect, including a refusal. Check durable state and duplicate effects.
- [ ] **V09** Open multiple tabs, close the upload owner and verify handoff without duplicate submissions.
- [ ] **V10** Background and resume during a game. Verify clocks, subscription recovery and authoritative state.
- [ ] **V11** Repeat representative workloads on constrained mobile hardware and check the fallback when workers are unavailable.
- [ ] **V12** Terminate a worker during a write, restart and verify recovery. Switch accounts and check that stale messages cannot cross sessions.

## Work log

Codex · 2026-12-25 · [Latest results](#frame-headroom)

| IDs | Decision and evidence | Open verification |
|---|---|---|
| A01–A18 | [Runtime, ownership and lint](CLIENT_WORKER_EVIDENCE.md#execution-and-ownership) | Supervision, restarts and tab handoff |
| W01–W06, W09–W14, W16–W21, W24–W28 | [Sync and realtime](CLIENT_WORKER_EVIDENCE.md#sync-and-realtime) | OPFS, reconnect, frame pacing and ownership loss |
| W03, W07–W08, W15, W22–W23, W29–W49, W61–W65, W76–W82, W111 | [Computation and data](CLIENT_WORKER_EVIDENCE.md#computation-and-data) | Cold loads, other games and mobile graphics |
| F01 | Open | Capture Pong with and without a large sync on the same device. |
