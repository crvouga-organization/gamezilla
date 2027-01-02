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

The `v31` forecast budgets **$2,739.95/month planned** (**$2,723.95/month public**, `$27.24` per million matches, p10–p90 `$25.42–$36.37/M`, single-node `PS_160` at `$96/mo` / `1.90 vCPU`) at 4 million active players and 100 million monthly matches, using [Cloudflare's public rates](https://developers.cloudflare.com/durable-objects/platform/pricing/).

When puzzle rating quota is unlimited, clients skip separate `consumeQuota(puzzleRatedSolve)` mutations and pass `chargeQuota: true` to `ratePuzzleAttempt`, while the server skips ledger inserts when unlimited and dedupes prior start charges when limited (`puzzleFeed` 4→2 req, 18→5 SQL, 2→1 receipts; single `puzzle` 19→13 SQL, 3→2 receipts; `-$88.39/mo` at 4M).

Both rated and casual ongoing open-info online matches group moves in WebSocket attachments and sealed client copies while all keepers are connected. Legacy keepers cap groups at 80 entries; rooms hold up to 120 when every socket advertises recovery of 120. The 12,000-byte limit, disconnects, private events, effects and game endings flush immediately. The forecast keeps the conservative 80-ply-per-write rate (`onlineMatch.roomRows = 2` per seat for the eight-ply sample).

After a crash and the ten-second settle window, the room retains the previous HMAC seal key (`_late`) on the settled log tail until any new command commits. An unopposed player returning late with a room-sealed move restores it with its original server timestamp; once a new move or timeout commits, stale or forged returns are refused.

The v25 app test used four requests, 73 SQL statements and 22,641 response bytes for a two-player resignation (including four presence reports, three sync receipts, one 294-byte game and one 198-byte archive entry). The v26 forecast returns 12-byte bucket IDs when pruning receipts (600 vs 2,325 bytes for 25 distinct pairs; modeled saving $2.37/month).

Friend games flush on ply 15 after 14 entries (11,581 bytes). From 8 to 70 plies, PGN grows from 135 to 499 bytes per seat and binary history from 11 to 70. The $50 PlanetScale alert allows temporary branches and load tests above the $5 tier.

**Architecture decision:** Postgres per-move journaling, self-hosted `workerd` servers (`celld` ended in December 2026) and rated timed P2P were dropped to keep one Durable Object per match and one Postgres database simple. Direct P2P remains deferred to untimed/casual friend play and real-time latency use cases.

## Local rated room resource sample

A Bun run used the [authoritative room fixture](../product/play/game-session-shared/tests/authoritative-turn-match-fixture.ts) with standard chess, a five-minute clock, two attached wire peers and the Durable Object storage adapter over in-memory KV. It alternated the original and optimized chess position checks on ten legal lines, 100 games per version, with 70 plies per game. Room command CPU from `process.cpuUsage()` averaged 0.874 ms per ply before and 0.472 ms after. At the modeled 10,371 plies per second, the latter is roughly 4.9 CPU cores for commands alone. A separate single-line run measured 0.890 and 0.531 ms. The recognizer remembers one exact, validated position string and never reuses a mutable board.

Keeping 200 measured rooms with 400 attached peers, plus one warmup room, grew the garbage-collected JS heap by 11.28 MB between 50 and 200 measured rooms, roughly 75 KB per additional room including the fixture. Process RSS grew by 46.90 MB over that interval. Real sockets, TLS, production persistence, wakeups and network queues are excluded. For example, a ten-minute average match at 96 million rated games a month and a fourfold peak would mean about 88,889 concurrent rated rooms and 177,778 player connections before spectators. The ten minutes is a scenario, not a measured session length.

Cloudflare bills elapsed room time. The sample cannot establish a change to the invoice, so the forecast keeps its 20 ms awake per message and unchanged durable write count.
