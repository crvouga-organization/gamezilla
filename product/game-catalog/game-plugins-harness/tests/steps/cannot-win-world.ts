import { requireTwoPlayerSide } from '@platform/turn-game-shared/game-rules';
import { givenMultiplayerClock } from '@product/game-matchmaking-harness/matched-game-fixtures';
import {
  acceptedMoves,
  bothBoards,
  matchedGameOf,
  pairOf,
} from '@product/game-matchmaking-harness/matched-game-world';
import type { GameSessionSide } from '@product/game-session-shared/game-session-state';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';
import { present } from '../present-value';
import { turnGameOf } from './game-world';
import { pairedAt } from './matched-game';

export function cannotWinLine(w: HarnessWorld): readonly string[] {
  const line = turnGameOf(w).fixtures.secondSideCannotWin;
  if (line === undefined)
    throw new Error(
      `${turnGameOf(w).label} names no position its second side cannot win`
    );
  return line;
}

export async function cannotWinMatchedGame(
  w: HarnessWorld,
  people: readonly [string, string],
  clock: string
): Promise<void> {
  await pairedAt(w, people[0], people[1], clock);
  await acceptedMoves(w, cannotWinLine(w).slice(0, -1));
}

export async function matchedTimeLeft(
  w: HarnessWorld,
  side: GameSessionSide,
  ms: number
): Promise<void> {
  if (side === 'black')
    await acceptedMoves(w, [
      present(cannotWinLine(w).at(-1), 'cannotWinLine(w).at(-1)'),
    ]);
  const game = await matchedGameOf(w, pairOf(w)[0]);
  await w.s.apply(givenMultiplayerClock, pairOf(w)[0], {
    gameId: game.id,
    side: requireTwoPlayerSide(side),
    ms,
  });
  await bothBoards(
    w,
    (g) => (side === 'white' ? g.white_ms : g.black_ms) === ms
  );
}
