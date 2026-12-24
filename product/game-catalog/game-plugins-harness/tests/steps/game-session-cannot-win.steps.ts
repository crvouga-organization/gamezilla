import { inMatchedGame } from '@product/game-matchmaking-harness/matched-game-world';
import { readGameSessionTime } from '@product/game-session-harness/game-session-clocks';
import type { GameSessionLineup } from '@product/game-session-harness/game-session-lineup';
import { makeGameSessionMove } from '@product/game-session-harness/game-session-moves';
import type { GameSessionSide } from '@product/game-session-shared/game-session-state';
import { gameSessionTimeLeft } from '@product/game-session-shared/game-session-state';
import { Given } from '@product/test-world-harness/define';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';
import { cannotWinLine, matchedTimeLeft } from './cannot-win-world';
import { clockChoice, current } from './game-session-set-up-world';
import { gameOf, setupGameSession } from './game-world';

const SECOND_MS = 1000;
const FIRST_SIDE = 'game-session-first-side';

async function cannotWinGame(
  w: HarnessWorld,
  lineup: GameSessionLineup
): Promise<void> {
  await setupGameSession(w, {
    ...lineup,
    moves: cannotWinLine(w).slice(0, -1),
  });
  w.memo.set(FIRST_SIDE, lineup.first ?? 'alice');
}

Given(
  'Alice and Bob have a game session played at {word} where the second side cannot win',
  async (w, clock: string) => cannotWinGame(w, { clock: clockChoice(clock) })
);
Given(
  'Alice and Bob have a game session under way where the second side cannot win',
  async (w) => cannotWinGame(w, {})
);
Given(
  '{actor} hosts a game session under way with {actor} on the first side where the second side cannot win',
  async (w, host: string, first: string) =>
    cannotWinGame(w, { host, first, second: host })
);
Given(
  'the {gameSide} has one second left',
  async (w, side: GameSessionSide) => {
    if (inMatchedGame(w)) return matchedTimeLeft(w, side, SECOND_MS);
    if (side === 'black')
      await w.s.apply(
        makeGameSessionMove,
        String(w.memo.get(FIRST_SIDE)),
        gameOf(w).shared.id,
        cannotWinLine(w).at(-1)
      );
    const game = await current(w);
    await w.s.advanceTime(
      gameSessionTimeLeft(game, side, await w.s.read(readGameSessionTime)) -
        SECOND_MS
    );
  }
);
