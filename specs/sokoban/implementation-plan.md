# Sokoban audit and implementation order

## Existing paths

Classic boards use row notation with run lengths and extension fields. The board
and position codecs represent a single worker, crates and fixed terrain. Steering
supports keyboard repeat, swipes, adjacent pushes and walking routes. The player
uses move and push counters, undo, redo and hints. The starter, Warehouse and
Boxoban packs share puzzle content. The move solver supplies par when known.
The push solver can provide a witness without proving move optimality. The star
threshold for two stars is the larger of par plus two and 125% of par rounded up.

Relay uses a separate row alphabet and revisioned room commands. Two seats share
a board and 64 history entries. One player can switch seats when the other is
free. Ten introductory shifts cover heavy assistance, sliding cargo, keys,
pressure gates and two portal symbols. The builder validates tile counts and
room shape. These rules do not automatically apply to classic packs.

## Priorities and acceptance checks

1. Make errors recoverable. Check classic deadlocks against known solutions,
   identify trapped crates and offer undo. Show solvability during editing.
2. Bring [Sokoban++ solution playback](https://joriswit.nl/sokoban/) to shared
   drafts. Search both movers through the room rules. Replay without publishing
   and keep exhausted searches distinct from budget limits.
3. Extend terrain in the shared rules before adding levels. Exercise portals with
   occupied exits and momentum, ice, directional entry, brittle floors, toggles
   and marked cargo. Require a legal witness for every new shift. Give every
   symbol an editor tool, a distinct shape and a spoken name.
4. Introduce original nested rooms inspired by the spatial reasoning in
   [Patrick’s Parabox](https://www.patricksparabox.com/). Specify entry, exit
   and pushing a closed face separately. Bound depth and reject containment
   cycles. Test moving a room with cargo inside, then leaving it. Show live
   miniatures and a reduced-motion transition.
5. Extend control and history. Test solo keyboard switching alongside two
   independent clients, turn ownership, drag-to-push paths, checkpoints and
   rewind. Never apply a planned route after another player changes the board.
6. Verify the affected packages, record browser demonstrations, and run both
   repository preflight and full PR verification before review.
