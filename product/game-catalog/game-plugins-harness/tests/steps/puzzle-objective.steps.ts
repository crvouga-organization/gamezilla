import { winGamePuzzleApartBothWays } from '@product/game-session-harness/puzzle-finishes';
import {
  puzzleWonAnotherWay,
  winKnownPuzzleAnotherWay,
} from '@product/game-session-harness/puzzle-moves';
import { readPuzzleState } from '@product/game-session-harness/puzzle-probe';
import { Given, When } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';
import {
  cutConnection,
  otherDevice,
} from '@product/test-world-harness/platform';
import { focusActor } from '@product/test-world-harness/shell-actions';
import { turnGameOf } from './game-world';
import {
  enterFixturePuzzle,
  focusPuzzle,
  puzzleGameId,
  SETTLE_MS,
} from './puzzle-world';

Given(
  "{actor} is solving the game's known puzzle that can be won another way",
  async (w, actor: Actor) => {
    const fixture = puzzleWonAnotherWay(turnGameOf(w));
    await enterFixturePuzzle(w, actor, fixture);
  }
);

When('{actor} plays the other winning last move', async (w, actor: Actor) => {
  await w.s.apply(focusActor, actor);
  await w.s.apply(winKnownPuzzleAnotherWay, actor, puzzleGameId(w));
});

Given(
  '{actor} has won the puzzle another way offline',
  async (w, actor: Actor) => {
    await cutConnection(w, actor);
    await focusPuzzle(w, actor);
    await w.s.apply(winKnownPuzzleAnotherWay, actor, puzzleGameId(w));
    await w.s.until((surf) => readPuzzleState(surf, actor), {
      maxMs: SETTLE_MS,
      pred: (state) => state === 'solved',
    });
  }
);

Given(
  '{actor} has won the puzzle a different way on each device offline',
  async (w, actor: Actor) => {
    await w.s.apply(
      winGamePuzzleApartBothWays,
      actor,
      otherDevice(actor),
      puzzleGameId(w)
    );
  }
);
