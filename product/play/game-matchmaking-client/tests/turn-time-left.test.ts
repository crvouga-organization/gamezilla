import { expect, test } from 'bun:test';
import { turnLeftMs } from '@libs/game-matchmaking-client-ts/turn-time-left';
import { TURN_GRACE_MS } from '@libs/game-matchmaking-shared-ts/match-turn-limit';
import { MATCH } from './multiplayer-presentation-fixture';

const SHOWN_MS = 30_000;
const STARTED_MS = 5_000;
const DUE_MS = STARTED_MS + SHOWN_MS + TURN_GRACE_MS;
const game = {
  ...MATCH,
  turn: MATCH.black_id,
  turn_due_ms: DUE_MS,
  turn_due_revision: MATCH.revision,
};
const limit = { seconds: 30, winners: () => [] };

test('a turn shows its own time without the moment kept for a late card', () => {
  const left = (side: 'white' | 'black', nowMs: number) =>
    turnLeftMs(game, side, { limit, nowMs });
  expect(left('black', STARTED_MS)).toBe(SHOWN_MS);
  expect(left('black', STARTED_MS + 12_000)).toBe(18_000);
  expect(left('black', DUE_MS)).toBe(0);
  expect(left('white', STARTED_MS + 12_000)).toBe(SHOWN_MS);
});

test('a seat a computer player holds shows a full turn', () => {
  expect(
    turnLeftMs({ ...game, stand_ins: 'black' }, 'black', {
      limit,
      nowMs: STARTED_MS + 12_000,
    })
  ).toBe(SHOWN_MS);
});
