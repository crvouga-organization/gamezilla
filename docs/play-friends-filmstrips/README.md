# Play with friends filmstrips

Screenshots of the running app, captured on 26 December 2026. Chess stands in for any game. Up to three phones (host, friend and watcher) are shown at each moment.

- [filmstrips.html](./filmstrips.html): before, at commit `399e8a7cbe`.
- [after.html](./after.html): after the fixes below.

## Fixed

1. Filling, declining or withdrawing a seat keeps everyone ready. Changing the settings or leaving a seat still asks again.
2. Resigning goes straight to the result, so a rematch offer is never covered.
3. The host is told who declined an invitation.
4. Accepting an invitation or taking a seat counts as ready.
5. Invite a friend is the main button while a seat is empty.
6. A friend is told when the host closes the table.
7. A watcher is no longer told that all seats are taken while one is only invited.
8. A long name no longer cuts off the turn line.
9. People has a labelled Invite button. The arrival message shows the real name and goes away on time.

## Still open

1. Back closes the table without warning the host.
2. Setup changes shape when the table opens. Play on disappears, the time menu turns into two buttons and Swap sides appears.
3. The waiting friend sees a nearly empty page until the host opens a table.

## Not captured

Offline play, blocked invitations, games with more than two seats, private setup such as Battleship, and draw offers.
