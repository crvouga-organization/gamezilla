import type { PuzzleRecord } from '@platform/turn-game-shared/game-puzzle-feed';
import type { GameRules } from '@platform/turn-game-shared/game-rules';
import type { PuzzleMoveJudgement } from '@product/game-puzzle-shared/puzzle-judge';
import { judgePuzzleAction } from '@product/game-puzzle-shared/puzzle-judge';
import type { PuzzleGame } from '@product/game-puzzle-shared/puzzle-setup';
import type { TurnHarnessGame } from './harness-game';
import type { PuzzleFixture, PuzzleFixtureMove } from './known-puzzles';

export function puzzlesOf(game: TurnHarnessGame) {
  const puzzles = game.shared.turnGame.capabilities.puzzles;
  const known = game.fixtures.puzzles;
  if (puzzles === undefined || known === undefined) return null;
  const puzzleGame: PuzzleGame = { rules: game.shared.turnGame.rules, puzzles };
  return { puzzleGame, known };
}

export function rulesTrail(
  rules: GameRules,
  record: PuzzleRecord
): readonly string[] {
  const trail = [record.position];
  for (const action of record.line) {
    const played = rules.play(trail.at(-1) ?? '', action, '', []);
    if (played === null) break;
    trail.push(played.position);
  }
  return trail;
}

export function judged(
  puzzleGame: PuzzleGame,
  fixture: PuzzleFixture,
  move: PuzzleFixtureMove
): PuzzleMoveJudgement {
  return judgePuzzleAction({
    game: puzzleGame,
    position: rulesTrail(puzzleGame.rules, fixture.record)[move.at] ?? '',
    line: fixture.record.line,
    idx: move.at,
    solverSide: fixture.solverSide,
    action: move.action,
  });
}

export const kindOf = (verdict: PuzzleMoveJudgement) =>
  verdict.kind === 'correct' ? `correct (${verdict.via})` : verdict.kind;
