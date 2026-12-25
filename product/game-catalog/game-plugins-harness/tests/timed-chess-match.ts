import { expect } from 'bun:test';
import {
  bothBoards,
  move,
  resignedBySecond,
} from '@product/game-matchmaking-harness/matched-game-world';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';
import { present } from './present-value';
import { pairedAt, victoryMoveAt } from './steps/matched-game';

function blitz(s: OpenHarness, testId: string): HarnessWorld {
  return {
    s,
    memo: new Map(),
    ctx: {
      packageName: '@product/game-plugins-harness',
      featureUri: testId,
      featureName: 'Matched game history',
      scenarioName: 'Review a rated Chess game',
      scenarioLine: 0,
      tags: [],
      testId,
      variant: { id: 'chess', label: 'Chess' },
    },
  };
}

function measuredTurn(
  before: MultiplayerGame,
  after: MultiplayerGame,
  delay: number
) {
  const white = before.turn === before.white_id;
  const key = white ? 'white_ms' : 'black_ms';
  const remaining = present(after[key], 'remaining clock');
  const spent = present(before[key], 'starting clock') - remaining;
  if (after.revision <= 2) {
    expect([after.white_ms, after.black_ms]).toEqual([300_000, 300_000]);
    expect(spent).toBe(0);
    return null;
  }
  expect(spent).toBeGreaterThanOrEqual(delay);
  expect(spent).toBe(
    present(after.clock_at_ms, 'next turn') -
      present(before.clock_at_ms, 'start')
  );
  return { side: white ? 'white' : 'black', spent, remaining } as const;
}

export async function finishBlitz(s: OpenHarness, testId: string) {
  const w = blitz(s, testId);
  let game = await pairedAt(w, 'alice', 'bob', '5+0');
  const turns = [];
  const delays = [2_000, 3_000, 7_231, 11_543, 1_079, 2_105];
  for (const [index, delay] of delays.entries()) {
    const before = game;
    const actor = index % 2 === 0 ? 'alice' : 'bob';
    const uci = victoryMoveAt(w, index);
    await w.s.advanceTime(delay);
    expect((await move(w, actor, uci)).result.ok).toBe(true);
    game = await bothBoards(w, (next) => next.revision === index + 1);
    turns.push({ position: game.fen, time: measuredTurn(before, game, delay) });
  }
  await w.s.advanceTime(4_000);
  const result = await resignedBySecond(w);
  expect(result.outcome).toBe('white');
  expect(result.reason).toBe('resignation');
  expect(result.white_rating_diff).not.toBeNull();
  expect(result.black_rating_diff).not.toBeNull();
  expect(result.fen).toBe(game.fen);
  expect(present(result.white_ms, 'final')).toBeLessThan(
    present(game.white_ms, 'after last move')
  );
  return turns;
}
