# Low costs and local-first sync

Flat plans cover 100 Lichess-like people a month (1,000 at $10.07) and little more after that. Minimize server work.

## Where the money goes

`bun apps/stack/scripts/cost-report-data.ts` recomputes the forecast for 1 to 1,000,000,000 monthly users from [the model](../product/infrastructure/infra-cost-shared/src/infra-cost-actions.ts). Rerun after changes.

## Funding free play

The optional [subscription](MONETIZATION_STRATEGY.md) nets about $5.10 a month per subscriber. At 100,000 Lichess-like players, 42 subscriptions cover projected infrastructure ($209.70).

## Cost checks

| Guard | What it holds |
| --- | --- |
| [Cost tests](../product/app-shell/app-shell-harness/tests/costs-online.test.ts) `costs-*.test.ts` | Each everyday action must match the model in requests, statements, looks and bytes, in both directions. Room rows and calls are not counted. |
| [Cost limits](../product/infrastructure/infra-cost-shared/src/infra-cost-slos.ts) | The most a month may cost at each size and per action. |
| [Daily production check](../product/app-shell/specs/cost-efficiency.openslo.yaml) | What the provider metered. |

When a cost test fails, raise the model only if the extra work is worth its price, and say why in the pull request.

## A change without a number is not seen

Every server write to a synced row moves a number in `sync_engine_topic_seq`. A device refetches a list only when one of its numbers moved, and trusts an unmoved number for up to a week.

- Saves, outbox consumers and scheduled rounds move numbers through the domain's topic map. Give each new table an entry.
- Any other write, including hand repairs and test rows, calls `notifyChannels`.
- A list with `changesWith: 'owner'` listens to the numbers of its owner only. Name every other number in `changesAlsoWith`.
- A list showing strangers sets `trustedForMs` (new names appear 15 minutes later).
- `commands.every-change-moves-a-number` checks every command in every order.

## Lists that grow for good need a bookmark

A query with `bookmark` records how far the device copy reaches, so the server sends only later entries plus those the device names as still open.

- An entry that can still change must count as open.
- A write behind the bookmark, such as erasing an account or a friendship change, moves `behind-bookmarks`.
- Entity queries return complete tables. Devices keep rows that a later answer leaves out.
- `commands.bookmarks-miss-nothing` compares a device with a bookmark to a device without one.

## Rooms sleep

A sleeping room or hub costs nothing, even with people connected. Timers, unfinished background work and outgoing connections keep it awake, so use alarms only when something is due.

`groupedSaves` saves moves in groups while two players hold them. Never group an ending or an event only one device knows.

## Small changes travel together

A `sharedLater` mutation waits until an urgent change goes out, the app is hidden or opened, or its wait ends. Puzzle steps wait 30 seconds. A closed tab sends nothing, so a waiting change may arrive only when that device opens the app again. Results, purchases and what others see never wait.

## Change stored and sent formats in two releases

Busy rooms stay on old code for up to a day, installed apps much longer. Release the reader first and the writer in the next release. These switches follow that order:

- `groupedSaves` in [spaces](../product/spaces/spaces-shared/src/space-module.ts), [matches](../product/play/game-matchmaking-shared/src/match-room.ts) and [game sessions](../product/play/game-session-shared/src/game-session-definition.ts)
- `PACK_FROM_CHARACTERS` in [packed rows](../platform/room/room-adapter-durable-object-shared/src/packed-rows.ts)
- `takesIn` in [puzzle steps](../product/play/game-puzzle-shared/src/change-attempt-mutation.ts)
- `forgetSettledReceipts` in [history pruning](../product/app-shell/app-root-server/src/history-pruning.ts)

## How long the server keeps what

| What | Kept |
| --- | --- |
| Matches, finished puzzles, spaces | For good. Deleting an account removes the person from them. |
| Full receipts of saved changes | 7 days (from the device date if its clock was ahead), then a fingerprint for 13 months. |
| [Delivered internal messages](../platform/outbox/outbox-shared/src/prune-settled.ts) | At least 24 hours, after all deliveries finish and reconciliation catches up. |
| [Earlier opponent requests](../platform/matchmaking/matchmaking-sql-shared/src/earlier-searches.ts) | 24 hours |
| Used daily allowances | 100 days |
| Room of a finished match | Until its result is saved |
| Room of a stopped space | Emptied at once; its last state stays in one file for export and deletion. |

## Storage forecast

The `v32` forecast budgets **$2,636.19/month planned** (`$26.20` per million matches, p10–p90 `$24.29–$34.87/M`, one `PS_160` node) at 4 million active players and 100 million monthly matches, using [Cloudflare's public rates](https://developers.cloudflare.com/durable-objects/platform/pricing/). The cost report prints the rest.

- With unlimited puzzle quota, `ratePuzzleAttempt` takes `chargeQuota: true` instead of a separate `consumeQuota` mutation.
- Online match groups hold 80 entries (120 when every socket allows it), at most 12,000 bytes. Disconnects, private events, effects and endings flush at once.
- After a crash the room keeps the previous seal key (`_late`) until a new command commits, so an unopposed late player can restore a sealed move.

**Decision:** one Durable Object per match and one Postgres database; no per-move journaling, self-hosted `workerd` or rated timed P2P.

## Local rated room sample

The [authoritative room fixture](../product/play/game-session-shared/tests/authoritative-turn-match-fixture.ts) played 100 five-minute chess games of 70 plies: 0.472 ms room CPU per ply (0.874 before the position cache) and about 75 KB of heap per extra room. Sockets, TLS, persistence and wakeups are left out, so the forecast keeps 20 ms awake per message.
