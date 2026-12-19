# Connect Four play and review

## Benchmark and priorities

1. Preserve classic records, the three bot levels and the two-player quick match with clock choices. [Board Game Arena](https://en.boardgamearena.com/gamepanel?game=connectfour) sets the baseline for browser play with friends and strangers. Existing preferences control confirmation, motion and last-disc emphasis. The hard bot searches up to 16 plies within a node budget. It cannot guarantee perfect play.
2. Add configurable play against friends and bots. [Papergames](https://papergames.io/en/connect4) offers wider grids. [Hasbro](https://instructions.hasbro.com/en-us/instruction/connect-4-game-instructions) offers a bottom removal variant. Cover both with keyboard and pointer input, sound, move history, bots and a series score.
3. Extend the existing review graph, graded moves, staged hints, practice branch and one to three move lessons. Evaluate pops alongside drops and teach why a support disc can lose. Keep bounded estimates distinct from forced outcomes.
4. Follow up separately on rated pools per ruleset, explicit rematch seat choice, additional powers and exhaustive solving. No verified comparison was available for Connect4.games.

## Acceptance criteria

- Default play retains 7×6 gravity and four in a row. A wide game has eight columns and seven rows. On 9×7 a line of four stays live and five wins. Board, mode and match length compose before play. Restart retains all three.
- Pop Out permits removing only a disc of the mover’s color at the bottom. The rest of that column shifts down. If both sides connect, the mover wins. A full board stays playable if a pop remains. A round draws after twice the board capacity in actions without a winner.
- Best of three and five require two and three wins respectively. Each new round clears the board and alternates the opener. Draws score zero. To bound drawn series, end in a draw after four times the target number of rounds without a clinch.
- History preserves the rules and action kind. Replaying or practicing a pop must never reinterpret it as a drop. A recorded game remains unchanged when practicing.
