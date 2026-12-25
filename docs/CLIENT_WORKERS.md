# Client worker checklist

Keep input and rendering responsive during sync, play, analysis and imports. Use **F01** to verify the remaining device risks. The ranks below are the original estimates. Open items include partially migrated paths, platform limitations and device checks. Use current traces to decide what to move next.

[Latest pass](#frame-headroom) · [Actors](#actor-abstraction) · [Foundation](#foundation) · [1–15](#exceptional-return) · [16–35](#very-high-return) · [36–60](#high-return) · [61–90](#medium-return) · [91–111](#low-return) · [Verification](#verification) · [Work log](#work-log)

## Tracking progress

- Keep IDs stable. Add new candidates after W121. Check only verified decisions. Reopen on regressions.
- Log owner, date, decision, tests, measurements and next action. Group related IDs. Use **moved**, **optimized in place**, **kept on main** or **already covered**. Leave deferred work unchecked.
- Update on landing or when decisions change. Keep player data, tokens and private traces out.

## Frame headroom

Codex · 2026-12-25 · Local measurements only. [Earlier work](CLIENT_WORKER_EVIDENCE.md) covers ownership, lint and baseline tests. Serialized bytes approximate message size. F01 and V11 still require device traces.

### Interaction pass

- [x] **W112 · Hidden panes.** [Release display watches](../platform/sync-engine/sync-engine-client/tests/solid-bindings.test.tsx) until reveal. Keep commands, account state and [match restoration](../product/play/game-matchmaking-client/src/return-to-game-offer.tsx) live. All 939 game scenarios passed after fixing stale match restoration. Fifty hidden notifications caused zero display reads, previously 50. Five replacements of a hidden 2,000-row list dropped key lookups from 10,000 to zero. [Observers, timers and artwork](../platform/ui/ui-client/tests/kept-screen-resources.test.tsx) pause too.
- [x] **W113 · Delivery.** [Fold repeated SQL updates](../platform/std/clock-client/tests/display-refresh.test.tsx) after hydration. Check time every six reads. [Pooled replies](../product/app-shell/app-actors-client/tests/actor-delivery.test.ts) include immediate promise and reactive callbacks. Both queues yield at 1 ms or 24 items with an 80 ms fallback. These are soft limits. One callback can overrun. Gameplay, sync and room commits bypass pacing.
- [x] **W114 · Scheduling.** [Pause speculative imports and mounts](../platform/std/clock-shared/tests/foreground-work.test.ts) during startup, input, hidden pages, simulation and slow frames. Limit new pool work to one slot. Resume queued work in separate turns. In-flight imports can finish.
- [x] **W115 · Input.** [Invite picker](../platform/ui/ui-semantic-client/tests/portrait-choice.test.tsx) maps visible rows and overscan. Replacing 10,000 entries with the same people fell from 7.5 to under 0.01 ms closed and 13.6 to 0.2–0.4 ms open. [Restoring focus](../platform/ui/ui-client/tests/screen-focus.test.tsx) near the start of 130 controls cut ancestor checks from 129 to two.
- [x] **W116 · Sync.** [Entity batches](../platform/sync-engine/sync-engine-client/tests/sync-entity-payload.test.ts) from 16 KiB cross the UI as blobs. SQLite revalidates before merging. Median clone and validation for 4,096 rows fell from 3.43 to 0.04 ms in 30 V8 runs. Owner parsing added 0.65 ms. Result queries retain schema validation.
- [x] **W117 · History.** A [single correction](../product/play/game-session-client/tests/history-projection.test.tsx) across 5,000 games of 100 moves fell from 25.3 to 2.9 ms with 4,999 rows retained. Across 100 games, [position search](../product/play/game-session-client/tests/history-explorer.test.tsx) reduced calling-thread work from 48.7 to 1.04 ms in Quoridor, 13.8 to 0.39 in Connect Four and 0.76 to 0.26 in chess.
- [x] **W118 · Text search.** [Index large archives](../product/play/game-session-client/tests/history-index.test.tsx) once per immutable move list, starting at 12,000 uncached moves. A 500,000-move literal search took 66 ms originally. The built actor took 3.83 ms to send pages and collect results plus 1.58 ms to search, 20.9 ms elapsed across ten warm Bun runs. Excludes rendering. Numbered searches skip this index. Longest-turn ranking waits for expansion.
- [x] **W119 · Frames.** Omit duplicate boards and reuse validated positions. Across 1,200 frames, serialized publications shrank another 16–28% for Pong and 58–79% for Light Cycles. All six position hashes matched. [Concurrency tests](../product/app-shell/app-shell-harness/tests/responsiveness-during-sync.test.ts) exercise Pong input and Search through a 500-request sync and reconnect using virtual time.
- [x] **W120 · Hosting.** All 27 actors started in each production bundle. Pong and Light Cycles each accepted 21 snapshots and published 65 positions without tick regression alongside 509–552 SQLite WASM refreshes. Stack startup used 1,967,527 of 1,998,000 bytes.
- [x] **W121 · Date search.** [Compare local calendar days](../product/play/game-session-client/tests/history-index.test.tsx) without formatting every timestamp. Date-only filters skip player and move lookups. Median first month filter over 5,000 games fell from 14.82 to 1.34 ms across 15 Bun runs. Repeat filters took 0.16 ms. Tested in three time zones. Excludes rendering.

### Earlier measurements

- [x] **1, 8, 15 · Sync.** [Membership indexing](../product/spaces/spaces-shared/tests/profile-foreign-topics.test.ts) cut refresh derivation from 121 to 0.6 ms. A 4,096-row request shrank from 151,553 to 41 bytes. Reconnect coverage for 1,000 scopes fell from 23–26 to 0.034 ms. Cold startup fell from 16 requests to three, repair from 34 to three.
- [x] **2, 11 · Layout.** Twenty title changes caused 20 layouts instead of 60 in Chromium. Square fitting needed two probes instead of five. Windowing mounted fewer than 20 of 500 games or 200 tournaments, fewer than 30 of 300 puzzles. Ten of 164 browser assertions failed on both revisions. Sorting 5,000 dated records fell from 14.6 to 1.3 ms.
- [x] **3–7, 13, 14 · Play and SQL.** Streaming removed steady UI encodes. Immediate control previews stay local. A hundred updates in a 256-member space shrank from 968,896 to 98,025 bytes. Restoring 512 entries and one queued command needed one UI reduction. One mapped update among 5,000 rows fell from 152 to 19 µs.
- [x] **9, 10, 12, 18 · Hosting and replay.** Lazy hosts overlap simulation startup with reads. [Five hundred seeks](../product/play/game-session-client/tests/session-replay.test.tsx) needed two requests or none with checkpoints. Local replay yields after eight games or 2 ms.
- [x] **16, 17 · Media and diagnostics.** Chrome median main task fell from 53.4 to 2.2 ms for a 4,096 × 3,072 JPEG and 24.7 to 4.7 ms for a 4.4M-character export. A bounded ring cut 10,000 events from 30.6 to 0.65 ms. Offload batches of 32 spans or more.
- [x] **19, 20 · Persistence.** A 583-clip refresh needed one index write and zero OPFS body reads. Batch 32 deletes. One hundred consecutive history updates shared one write. Keep durability barriers.

## Actor abstraction

Keep actor identity and state ownership independent of the execution host. Feature code uses typed domain ports. The composition root selects where actors run. Many actors may share a host. Preserve a single owner for each transaction or state transition that needs to be atomic.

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

[Budget tests](../product/play/game-session-shared/tests/simulation-budget.test.ts) check threshold arithmetic at 60, 90 and 120 Hz. Simulation callback timing excludes later reactive work and paint. Input-to-render samples end at presentation. Refresh losses are inferred. Validate actual device targets under F01.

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

Latest results appear under [frame headroom](#frame-headroom). Earlier work by Codex on 2026-12-25 is grouped below. Reopen on regressions and record the owner, date, evidence and next action.

| IDs | Decision and evidence | Open verification |
|---|---|---|
| A01–A18 | [Runtime, ownership and lint](CLIENT_WORKER_EVIDENCE.md#execution-and-ownership) | Supervision, restarts and tab handoff |
| W01–W06, W09–W14, W16–W21, W24–W28 | [Sync and realtime](CLIENT_WORKER_EVIDENCE.md#sync-and-realtime) | OPFS, reconnect, frame pacing and ownership loss |
| W03, W07–W08, W15, W22–W23, W29–W49, W61–W65, W76–W82, W111 | [Computation and data](CLIENT_WORKER_EVIDENCE.md#computation-and-data) | Cold loads, other games and mobile graphics |
| F01 | Open | Capture Pong with and without a large sync on the same device. |
