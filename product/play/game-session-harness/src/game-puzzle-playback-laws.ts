import { validation } from '@platform/assert-shared/singleton';
import { puzzleLineLayout } from '@platform/turn-game-shared/game-puzzle-feed';
import {
  type PuzzleGame,
  positionAt,
  positionTrail,
} from '@product/game-puzzle-shared/puzzle-setup';
import type { GameLaw } from './game-law-framework';
import { law } from './game-law-framework';
import { puzzlesOf, rulesTrail } from './game-puzzle-trails';
import type { TurnHarnessGame } from './harness-game';

function namesCells(
  puzzleGame: PuzzleGame,
  position: string,
  action: string
): void {
  const marks = puzzleGame.puzzles.marks(position, action);
  validation.ok(marks !== null, `${action} names no cells`);
  if (marks === null) return;
  validation.ok(
    puzzleGame.puzzles.isCell(marks.to),
    `${action} ends on ${marks.to}, not a cell`
  );
  if (marks.from !== null)
    validation.ok(
      puzzleGame.puzzles.isCell(marks.from),
      `${action} starts on ${marks.from}, not a cell`
    );
}

export function gamePuzzlePlaybackLaws(
  game: TurnHarnessGame
): readonly GameLaw[] {
  const of = puzzlesOf(game);
  if (of === null) return [];
  const { puzzleGame, known } = of;
  const layout = puzzleLineLayout(puzzleGame.puzzles);
  return [
    law(game, 'the line replays as its rules play it', () => {
      for (const { record } of known) {
        const trail = rulesTrail(puzzleGame.rules, record);
        const replayed = positionTrail(
          puzzleGame,
          record.position,
          record.line,
          record.line.length
        );
        validation.ok(
          JSON.stringify(replayed) === JSON.stringify(trail.slice(1)),
          `${record.id} replays to other positions`
        );
        validation.ok(
          positionAt(puzzleGame, record.position, record.line, layout.start) ===
            trail[layout.start],
          `${record.id} is not set up at its setup move`
        );
      }
    }),
    law(
      game,
      'a hint, a wrong move and a suggestion name cells of its board',
      () => {
        for (const fixture of known) {
          const trail = rulesTrail(puzzleGame.rules, fixture.record);
          for (const [index, action] of fixture.solution.entries())
            namesCells(
              puzzleGame,
              trail[layout.start + layout.solverStep * index] ?? '',
              action
            );
          namesCells(
            puzzleGame,
            trail[fixture.wrongMove.at] ?? '',
            fixture.wrongMove.action
          );
        }
        for (const junk of ['', 'not a cell at all'])
          validation.ok(
            !puzzleGame.puzzles.isCell(junk),
            `"${junk}" is taken for a cell`
          );
      }
    ),
  ];
}
