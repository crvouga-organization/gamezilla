import { expect } from 'bun:test';
import { passMatchedGameTime } from '@product/game-matchmaking-harness/matched-game-wait';
import {
  inMatchedGame,
  matchedGameOf,
  pairOf,
} from '@product/game-matchmaking-harness/matched-game-world';
import { passMultiplayerTime } from '@product/game-matchmaking-harness/multiplayer-time';
import { clockLeftMs } from '@product/game-matchmaking-shared/multiplayer-clock';
import {
  readGameSessionSeconds,
  readGameSessionTime,
} from '@product/game-session-harness/game-session-clocks';
import { gameSessionView } from '@product/game-session-harness/game-session-probe';
import type { GameSessionSide } from '@product/game-session-shared/game-session-state';
import { gameSessionTimeLeft } from '@product/game-session-shared/game-session-times';
import { Given, Then, When } from '@product/test-world-harness/define';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';
import {
  choose,
  chosen,
  clockChoice,
  current,
  toldOf,
} from './game-session-set-up-world';
import {
  AT_THE_DEADLINE,
  hostOf,
  setupGameSession,
  sideOf,
} from './game-world';

const SECOND_MS = 1000;

function secondsShown(w: HarnessWorld, side: GameSessionSide): Promise<number> {
  return w.s.read(readGameSessionSeconds, hostOf(w), side);
}

Given(
  'Alice and Bob have a game session under way played at {word}',
  async (w, clock: string) => setupGameSession(w, { clock: clockChoice(clock) })
);
Given('{int} seconds have passed', async (w, seconds: number) => {
  if (inMatchedGame(w)) {
    await passMatchedGameTime(w, seconds * SECOND_MS);
    return;
  }
  await w.s.advanceTime(seconds * SECOND_MS);
});
Given(
  '{actor} has chosen {word} for the game session',
  async (w, actor: string, clock: string) =>
    chosen(w, actor, { operation: 'clock', ...clockChoice(clock) })
);
Given(
  'the {gameSide} has run out of time',
  async (w, side: GameSessionSide) => {
    if (inMatchedGame(w)) {
      const game = await matchedGameOf(w, pairOf(w)[0]);
      const now = await w.s.read((s) => s.harness.clock.now());
      await w.s.apply(passMultiplayerTime, clockLeftMs(game, side, now));
      return;
    }
    const game = await current(w);
    await w.s.advanceTime(
      gameSessionTimeLeft(game, side, await w.s.read(readGameSessionTime))
    );
    w.memo.set(AT_THE_DEADLINE, true);
  }
);

When('{actor} chooses an untimed game session', async (w, actor: string) =>
  choose(w, actor, { operation: 'untimed' })
);

Then(
  'the first side has {int} seconds and the second side has {int} seconds',
  async (w, first: number, second: number) => {
    expect(await secondsShown(w, 'white')).toBe(first);
    expect(await secondsShown(w, 'black')).toBe(second);
  }
);
Then(
  'the {gameSide} has {int} seconds',
  async (w, side: GameSessionSide, seconds: number) => {
    expect(await secondsShown(w, side)).toBe(seconds);
  }
);
Then('{actor} wins the game session on time', async (w, actor: string) => {
  const side = await sideOf(w, actor);
  const game = await w.s.until((s) => gameSessionView(s, hostOf(w)), {
    pred: (seen) => seen.current?.status === 'completed',
  });
  expect(game.current?.outcome).toBe(`${side} wins on time`);
});
Then(
  '{actor} is told that clock choice is not offered',
  async (w, actor: string) => toldOf(w, actor, 'invalid time choice')
);
