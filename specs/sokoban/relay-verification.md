# Checking a shared warehouse

The editor enables **Check solution** once the board passes structural validation.
Checking a draft leaves the published board, seats, undo history and draft unchanged.
Both movers can act in any order. Each directional input costs one move, including
a heavy push that advances both movers. Switching seats costs nothing.

For the portal handoff below, mover 1 pushes right, then mover 2 moves right twice.
The replay ends after three moves and two pushes. Stepping back once restores the
crate on the exit portal. Returning to editing preserves the draft.

```
###########
#1$0##2 0.#
###########
```

Search uses the shared room transition for every move. It retains mover and cargo
identity and tracks consumed tiles. Exhausting all reachable positions proves
that the board has no solution. Reaching the 12,000-position budget leaves
solvability unknown. A successful replay minimizes moves, with no push tie-break.
