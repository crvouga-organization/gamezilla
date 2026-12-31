# Low costs and local-first sync

The app must cost its flat plans up to 1,000 people a month and only a little more after that. It gets there by asking the server for as little as possible. These rules keep it that way.

## Where the money goes

`bun apps/stack/scripts/cost-report-data.ts` recomputes the forecast for 1 to 1,000,000,000 monthly users from [the model](../product/infrastructure/infra-cost-shared/src/infra-cost-actions.ts). The review console shows it. Run it after every change to the model.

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
- A list that also shows people whose changes this device is not told of names in `trustedForMs` how long it trusts an unmoved number. The new name of a stranger is read when their page opens again 15 minutes later. While the page stays open, the old name stays.
- The command scenarios check this as `commands.every-change-moves-a-number`, for every command and in every order they try.

## Lists that grow for good need a bookmark

Without one, every new match would send the whole history again. A query with `bookmark` tells the device how far its copy reaches. Next time the server sends what came later, plus the entries the device names as still open.

- An entry that can still change must count as open.
- A write that changes something behind the bookmark moves `behind-bookmarks`. Erasing an account does, and a friendship that begins or ends, because old spaces of the friend come or go.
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
| Full receipts of saved changes | 7 days, then a fingerprint for 13 months |
| Delivered internal messages, earlier opponent searches | 7 days |
| Used daily allowances | 100 days |
| Room of a finished match | Until its result is saved |
| Room of a stopped space | Emptied at once. Its last state stays in one file for export and deletion. |
