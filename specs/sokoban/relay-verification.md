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

## Relay terrain notation

| Symbol | Rule |
| --- | --- |
| `R` and `r` | Amber triangle crate and matching goal |
| `B` and `b` | Mint diamond crate and matching goal |
| `=` | A mover or crate slides to the next non-ice tile or stops before an obstacle |
| `>`, `<`, `^`, `v` | A mover or crate may enter only in the arrow direction |
| `%` | The floor collapses when the square becomes vacant after a move |
| `T` and `G` | Occupying an empty switch toggles the doors. Closing a door on an occupant blocks the move |
| `0` and `9` | Each pair links two squares. Sliding cargo continues in the same direction after transfer |

Signal Yard takes nine moves. The first mover goes right three times and the
second goes right six times. Through Freight takes one right push per mover.
Undo restores both the occupants and the earlier floor and switch states.
