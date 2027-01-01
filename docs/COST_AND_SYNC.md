# Low costs and local-first sync

The app must cost its flat plans up to 100 Lichess-like people a month (1,000 at $10.07) and only a little more after that. Minimize server work.

## Where the money goes

`bun apps/stack/scripts/cost-report-data.ts` recomputes the forecast for 1 to 1,000,000,000 monthly users from [the model](../product/infrastructure/infra-cost-shared/src/infra-cost-actions.ts). Rerun after changes. See the review console.

## Funding free play

The optional [subscription](MONETIZATION_STRATEGY.md) preserves equal play, hosting and history after cancellation. Everyone starts with a neutral dinosaur and can try the 3D studio. Supporters can save and share a custom portrait. It stays until reset.

An even mix of US monthly and annual web plans yields $6/month per subscriber, or $5.10 after 15% for fees and losses. At 100,000 Lichess-like players, 42 subscriptions cover projected infrastructure ($209.70). Covering another $5,000 of work takes 1,022. Verify costs and net receipts before committing.

1,000 public Lichess games use ~0.8 MB plus indexes on device and 0 bytes ($0) in Postgres.

## Cost checks

| Guard | What it holds |
| --- | --- |
| [Cost tests](../product/app-shell/app-shell-harness/tests/costs-online.test.ts) `costs-*.test.ts` | The whole app plays each everyday action. Requests, database statements, looks and bytes must match the model. Doing less also fails, so that the model stays true. Room rows and room calls are not counted. |
| [Cost limits](../product/infrastructure/infra-cost-shared/src/infra-cost-slos.ts) | The most a month may cost at each size and per action. |
| [Daily production check](../product/app-shell/specs/cost-efficiency.openslo.yaml) | What the provider metered. |

If a cost test fails, find out why the action asks for more. Raise the model only when the extra work is worth its price, and say so in the pull request.

## A change without a number is not seen

Every server write to a synced row moves a number in `sync_engine_topic_seq`. A device asks for a list again only when one of the numbers that decide about it moved. It trusts an unmoved number for up to a week.

- Saves, outbox consumers and scheduled rounds move the numbers themselves, through the topic map of the domain. Give each new table a topic map entry.
- Any other write calls `notifyChannels`. That includes repairs by hand and rows a test writes straight into the server database.
- A list with `changesWith: 'owner'` listens to the numbers of its owner only. Name every other number in `changesAlsoWith`.
- A list that shows strangers sets `trustedForMs`: their new name appears when the page opens again 15 minutes later.
- The command scenarios check this as `commands.every-change-moves-a-number`, for every command and in every order they try.

## Lists that grow for good need a bookmark

Without one, every new match would send the whole history again. A query with `bookmark` tells the device how far its copy reaches. Next time the server sends what came later, plus the entries the device names as still open.

- An entry that can still change must count as open.
- A write that changes something behind the bookmark moves `behind-bookmarks`. Erasing an account, or beginning or ending a friendship, does.
- Entity queries return complete tables. Devices keep rows that a later answer leaves out.
- `commands.bookmarks-miss-nothing` compares a device with a bookmark to a device without one.

## Rooms sleep

A room or hub costs nothing while it sleeps, even with people connected. Timers, unfinished background work and outgoing connections keep it awake. Use alarms, and only when something is due.

Moves are saved in groups while at least two players hold them on their devices. A module allows that with `groupedSaves`. Do not group an event that ends a game or that only one device knows.

## Small changes travel together

A mutation with `sharedLater` waits on the device until an urgent change goes out, the app is hidden or opened, or its wait is over. Puzzle steps go out after 30 seconds without a new step. Closing a browser tab leaves no time to send anything, so a waiting change may reach other devices only when this one opens the app again. Results, purchases and anything other people see must not wait.

## Change stored and sent formats in two releases

A release leaves busy rooms and hubs on the old code for up to a day. Installed apps stay old for much longer. First release code that reads the new format, and in the next release code that writes it. These switches follow that order:

- `groupedSaves` in [spaces](../product/spaces/spaces-shared/src/space-module.ts), [matches](../product/play/game-matchmaking-shared/src/match-room.ts) and [game sessions](../product/play/game-session-shared/src/game-session-definition.ts)
- `PACK_FROM_CHARACTERS` in [packed rows](../platform/room/room-adapter-durable-object-shared/src/packed-rows.ts)
- `takesIn` in [puzzle steps](../product/play/game-puzzle-shared/src/change-attempt-mutation.ts)
- `forgetSettledReceipts` in [history pruning](../product/app-shell/app-root-server/src/history-pruning.ts)

## How long the server keeps what

| What | Kept |
| --- | --- |
| Matches, finished puzzles, spaces | For good. Deleting an account removes the person from them. |
| Full receipts of saved changes | 7 days, then a fingerprint for 13 months. If the device clock was ahead, the 7 days start at the date the device gave. |
| [Delivered internal messages](../platform/outbox/outbox-shared/src/prune-settled.ts) | At least 24 hours, after all deliveries finish and reconciliation catches up. |
| [Earlier opponent requests](../platform/matchmaking/matchmaking-sql-shared/src/earlier-searches.ts) | Eligible after 24 hours when earlier searches are cleaned up. |
| Used daily allowances | 100 days |
| Room of a finished match | Until its result is saved |
| Room of a stopped space | Emptied at once. Its last state stays in one file for export and deletion. |

## Storage forecast

The benchmark treats all online games as rated. Every rated move must survive losing both sockets and the room process. The eight-ply example budgets eleven writes (eight moves plus three other writes, estimated from the prior four-write budget that already counted the first move). Each additional ply costs one row. At 96 million online games of 70 plies, this adds 6,549.6 million writes per month over the previous grouped estimate. The forecast uses [Cloudflare's public rates](https://developers.cloudflare.com/durable-objects/platform/pricing/). The room tests count storage operations locally. Production billing and game lengths still need measurement.

The v25 app test selects rated play after seeding a year of games. A two-player resignation used four requests, 73 SQL statements and 22,641 response bytes, including four presence reports. It added three sync receipts, one 294-byte game and one 198-byte archive entry. A settle that only witnesses a room decision leaves no extra command receipt. Other endings, retries and fallbacks can cost more. One additional 195-byte permanent receipt per game would add about $70 a month after a year at 96 million online games per month under the assumed storage multiplier.

The v26 forecast uses 12 bytes per returned bucket ID when pruning receipts. PostgreSQL returned 600 bytes of ID values for 25 distinct device and account pairs, down from 2,325. Only the response uses shorter IDs. The server matches each to a unique full ID within that batch. If two would collide, or any ID is short or uses characters outside the supported ASCII set, the entire batch returns full IDs. Retention, stored keys and replay checks stay the same. At 573.2 million receipts per month the modeled reduction is 39.55 GB, or $2.37 at public rates. Grouped receipts and fallback batches save less.

Only explicitly casual online games can group moves. All sockets must advertise recovery of 120 moves to hold more than 80. The 12,000-byte limit, disconnects and game endings can flush the group earlier. In `negotiated-saves.test.ts` a 100-move game costs two log writes with updated players and three with a legacy keeper. The rated forecast takes no credit for this.

Friend games flush on ply 15 after 14 entries (11,581 bytes). From 8 to 70 plies, PGN grows from 135 to 499 bytes per seat and binary history from 11 to 70. The $50 PlanetScale alert allows temporary branches and load tests above the $5 tier.

## Local rated move storage experiment

Run [the journal benchmark](../platform/room/room-adapter-durable-object-harness/bench-rated-journal.sh) on Linux with PostgreSQL tools including pgbench, Python 3 and a disk-backed home directory. It starts an isolated database on a private Unix socket, clears inherited PostgreSQL settings and removes its temporary directory after shutdown. It never connects to the app database.

To exercise the modeled peak locally, run `platform/room/room-adapter-durable-object-harness/bench-rated-journal.sh 76 10371 20`. The arguments select writer connections, offered moves per second and the percentage of background operations that update a random row. The 20% mix is a sensitivity test. Run one benchmark at a time on an otherwise idle disk. The log separates schedule lag from execution time for both workloads. Use the total latency percentile when judging whether the database kept up. Percentiles of the two components cannot be added.

Run `platform/room/room-adapter-durable-object-harness/bench-rated-journal.sh --crash 76 10371` separately to interrupt writes after five seconds. Each connection appends sequentially to its own game, with one command in flight. The client log records every acknowledged transaction. Recovery checks every sequence number, command and payload against the client log, permits at most one extra commit per writer and checks that replay and retry converge. The test requires synchronous commits and fsync. It exercises a database process failure on local disk. It excludes the network, room clock, game rules, background workload, disk failure and failover.

In one PostgreSQL 18.7 run, all 51,537 acknowledged turns survived. Another 22 turns committed before their acknowledgements reached the clients. Resending acknowledged commands and retrying the next command produced exactly one next turn per game. Removing the first turn or changing its payload in separate local runs made the check fail as expected. This experiment gives no production cost credit.

The rated workload averages 2,593 plies per second, with an assumed peak of 10,371. With no arguments the benchmark offers 12,500 inserts per second for one minute on 48 connections alongside 13,345 synthetic indexed reads and 100 duplicate attempts per second. It checks for duplicate commands, stale revisions, gaps and changed contents after an immediate shutdown. Count inserted rows separately from completed SQL statements. The test reads the latest sequence inside the statement and does not implement game authorization or recovery of the room itself.

At the v26 public rate of $9,736.29 per month, eliminating all 6.72 billion rated move writes with zero replacement cost would still leave $3,016.29 per month, or $30.16 per million matches. The target is $560 per month. Even removing all room charges would leave about $1,771 for Workers, the database, files and logs. Other meters are unchanged.

Even a fast journal would need to account for database capacity, response bytes and room time. At 6.72 billion plies a month, each additional 10 ms awake per move costs about $105 and 100 bytes sent per move costs about $40.32 at the model's marginal rates. An extra statement per move raises modeled peak database demand from 13,049 to 23,419 statements per second, taking the modeled single-node plan from $190 to $379 before cleanup.

### Should rated rooms save moves to PostgreSQL?

**Keep the existing room writer.** The following option needs explicit approval and has no production implementation. One Durable Object would still check every move and own the clock. Before reporting a move to either player it would have to commit the accepted turn, command ID, revision and clock state to the existing database. After losing a connection it would read the committed revision and reconcile the command before resuming. A client could never supply the authoritative turn or time. There would be no unsaved rated moves or second authoritative log.

At four million players and 100 million matches a month, replacing 6.72 billion room writes would remove $67.20 per million matches. If the database returned 100 bytes per turn and added 10 ms of room time per turn, those would cost $0.40 and $1.05 per million respectively. That leaves **$65.75 per million in potential variable savings**, or $63.86 including the modeled $189 monthly increase in the database plan. Storage, cleanup, retries and network costs could reduce the saving further. The remaining public usage estimate of $31.62 per million still exceeds $5.60.

Each player would wait for a synchronous database trip. The local latencies below exclude the network and do not predict that change in player latency. The [stale writer](../platform/room/room-adapter-durable-object-harness/tests/live-state.test.ts) and [unauthorized player](../product/play/game-matchmaking-shared/tests/match-connect-hostile.test.ts) tests cover the current implementation. The SQL probes reject reused commands and occupied revisions. They do not prove safe clock recovery, room ownership after a restart, identity checks, rejection of skipped revisions or exactly-once rating settlement for a replacement writer. Those remain prerequisites.

For the forecast’s 1.33 capacity multiplier, run `bench-rated-journal.sh 76 13794 20`. With 76 writers the local machine accepted 13,744 turns per second for one minute, 32.5% above 10,371, with 22.66 ms p99. Restricting both the load generator and database to eight separate physical cores with `taskset -c 0-7` on this machine yielded 13,781 per second, 32.9% above peak, with 38.17 ms p99. The latter run recovered 826,827 inserts and rejected 354 conflicts. Both fell slightly short of the full reserve, with no cleanup running. Neither proves spare capacity on a hosted database.

### Would fixed-price servers reach the target?

**No.** celld ended in December 2026. Its successor, self-hosted [workerd](https://github.com/cloudflare/workerd), keeps one object per match. Local tests used a stand-in room, without the real room code:

- A workerd cluster uploads every commit to a bucket, about $30,000 a month at R2 prices.
- Local disk syncs once per move on one thread, 1,248 moves per second with 16 processes against a 10,371 peak.
- Batching moves into PostgreSQL reached 10,372 per second at 12.6 ms p99 and 13,783 at 29.3 ms, with 0.47 ms of simulated chess work per move. Killing everything during play lost none of 55,488 acknowledged moves. A control that answered before saving lost a move in 776 of 800 games.

Monthly estimates at four million players with every online game rated: today $9,846, rooms on Cloudflare saving to PostgreSQL about $3,460, rooms on three rented servers about $2,480, everything self-hosted about $1,500 to $2,200. The target is $560. Server figures use [Hetzner list prices](https://www.hetzner.com/dedicated-rootserver/matrix-ax/) before VAT at an assumed $1.17 per euro. They exclude staff time. Network delay, clock recovery and failover are untested.

## Local rated room resource sample

A Bun run used the [authoritative room fixture](../product/play/game-session-shared/tests/authoritative-turn-match-fixture.ts) with standard chess, a five-minute clock, two attached wire peers and the Durable Object storage adapter over in-memory KV. It alternated the original and optimized chess position checks on ten legal lines, 100 games per version, with 70 plies per game. Room command CPU from `process.cpuUsage()` averaged 0.874 ms per ply before and 0.472 ms after. At the modeled 10,371 plies per second, the latter is roughly 4.9 CPU cores for commands alone. A separate single-line run measured 0.890 and 0.531 ms. The recognizer remembers one exact, validated position string and never reuses a mutable board.

Keeping 200 measured rooms with 400 attached peers, plus one warmup room, grew the garbage-collected JS heap by 11.28 MB between 50 and 200 measured rooms, roughly 75 KB per additional room including the fixture. Process RSS grew by 46.90 MB over that interval. Real sockets, TLS, production persistence, wakeups and network queues are excluded. For example, a ten-minute average match at 96 million rated games a month and a fourfold peak would mean about 88,889 concurrent rated rooms and 177,778 player connections before spectators. The ten minutes is a scenario, not a measured session length.

Cloudflare bills elapsed room time. The sample cannot establish a change to the invoice, so the forecast keeps its 20 ms awake per message and unchanged durable write count.
