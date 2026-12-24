import { expect } from 'bun:test';
import { useUpPuzzleStartsToday } from '@product/game-session-harness/puzzle-allowance';
import { solveKnownPuzzle } from '@product/game-session-harness/puzzle-moves';
import {
  readPuzzleBoardPosition,
  readPuzzleOnBoard,
} from '@product/game-session-harness/puzzle-probe';
import {
  leavePuzzleForGameChoices,
  openGamePuzzles,
} from '@product/game-session-harness/puzzle-screen';
import {
  attemptGoBackToGameChoice,
  leaveToGameChoice,
} from '@product/game-session-harness/space-game-choice';
import { Given, Then, When } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';
import { focusActor } from '@product/test-world-harness/shell-actions';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';
import { anotherGame, joinHostsSpace } from './game-world';
import { pairedAt } from './matched-game';
import {
  enterPuzzles,
  puzzleGameId,
  required,
  SETTLE_MS,
  solverToMove,
  withAccount,
} from './puzzle-world';

const SPACE_PUZZLE = 'puzzle-other-play:space-puzzle';

const OPPONENT = 'charlie';

type SpacePuzzle = readonly [string | null, string | null];

async function spacePuzzleOf(
  w: HarnessWorld,
  actor: Actor
): Promise<SpacePuzzle> {
  return [
    await w.s.read(readPuzzleOnBoard, actor),
    await w.s.read(readPuzzleBoardPosition, actor),
  ];
}

Given(
  '{actor} and {actor} are playing a puzzle in a space',
  async (w, host: Actor, watcher: Actor) => {
    await withAccount(w, host);
    await withAccount(w, watcher);
    await enterPuzzles(w, host);
    await solverToMove(w, host);
    const shown = await spacePuzzleOf(w, host);
    await joinHostsSpace(w, host, watcher);
    await w.s.apply(focusActor, watcher);
    await w.s.until(
      async (surf) => [
        await readPuzzleOnBoard(surf, watcher),
        await readPuzzleBoardPosition(surf, watcher),
      ],
      {
        maxMs: SETTLE_MS,
        pred: (seen) => seen[0] === shown[0] && seen[1] === shown[1],
      }
    );
    w.memo.set(SPACE_PUZZLE, shown);
  }
);

Given(
  '{actor} has been paired up with an opponent for the game at {word}',
  async (w, actor: Actor, clock: string) => {
    await pairedAt(w, actor, OPPONENT, clock);
  }
);

When('{actor} returns to the puzzle in the space', async (w, actor: Actor) => {
  await w.s.apply(focusActor, actor);
  await w.s.apply(leaveToGameChoice, actor, puzzleGameId(w));
  await w.s.apply(openGamePuzzles, actor, puzzleGameId(w));
});

Then('{actor} keeps the same puzzle in the space', async (w, actor: Actor) => {
  await w.s.apply(focusActor, actor);
  expect(await spacePuzzleOf(w, actor)).toEqual<unknown>(
    required(w.memo.get(SPACE_PUZZLE), "the space's puzzle as it was")
  );
});

Given(
  '{actor} is a guest who has played {int} rated puzzles of another game offering puzzles today',
  async (w, actor: Actor, played: number) => {
    const other = anotherGame(w, 'puzzles').shared.id;
    await joinHostsSpace(w, actor, actor);
    await w.s.apply(openGamePuzzles, actor, other);
    await w.s.apply(useUpPuzzleStartsToday, actor, played);
    await w.s.apply(solveKnownPuzzle, actor, other);
    await w.s.apply(leavePuzzleForGameChoices, actor);
    await w.s.apply(attemptGoBackToGameChoice, actor, other);
  }
);
