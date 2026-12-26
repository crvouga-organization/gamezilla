# Puzzle Modes

Use these five names across games. A game can offer several modes.

| Family | Mode | How to play |
| --- | --- | --- |
| Puzzle Practice | Puzzle Packs | Choose a puzzle from an ordered collection. Progress is tracked per pack. |
| Puzzle Practice | Puzzle Feed | Solve a stream of puzzles. Use the available filters to narrow the selection. |
| Puzzle Practice | Daily Puzzles | Play the same numbered puzzle as everyone else in that game for the UTC day. |
| Puzzle Challenges | Puzzle Sprint | Solve as many puzzles as possible in 60 seconds. A miss or skip advances to the next puzzle. |
| Puzzle Challenges | Puzzle Survival | Build a streak without a timer. The first wrong move ends the run. |

## Choosing a name

- **Daily Puzzle** means one game’s puzzle for a particular day. The **Daily Puzzle Archive** lists earlier days for practice. Only solving on the puzzle’s own day extends the daily streak.
- **Standalone Puzzle** means a published puzzle opened outside a pack. A shared link can also open a specific feed or daily puzzle.
- **Pack Practice** recommends a pack puzzle to replay for more stars. **Missed Puzzles** and **Theme Practice** let players practice from challenge history without a timer or score.
- **Saved Puzzles** are bookmarks. **Puzzles to Revisit** includes unsuccessful attempts and scheduled practice.
- **Puzzle Review** steps through an attempt. A **Puzzle Playtest** checks a draft before publication.
- **Rated** and **unrated** describe how an attempt affects a rating. Hints, retries, filters and sharing are actions within an experience.

## Code

The [mode registry](../platform/turn-game/turn-game-shared/src/puzzle-modes.ts) defines the two families and the [label function](../product/spaces/spaces-client/src/mode-screens.tsx) supplies translated names.
Puzzle Packs and Puzzle Feed are also puzzle sources. Daily Puzzles can use either source. Games with both schedules use the feed schedule. Puzzle Challenges currently draw from previously played feed puzzles for that game.
