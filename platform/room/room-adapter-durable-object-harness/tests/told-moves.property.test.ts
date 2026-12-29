import { expect, test } from 'bun:test';
import { assertProperty } from '@platform/property-shared/assert-property';
import { ROOM_ERROR_TYPE } from '@platform/room-shared/types';
import fc from 'fast-check';
import { type RoomRules, spendEvening } from './evening';
import { evenings, PLAYERS_WAIT_MS } from './evening-actions';
import { movesIn, turns } from './turns';

type Outcome = Awaited<ReturnType<typeof spendEvening>>;

function expectOneStory(outcome: Outcome): void {
  const { order, names, logs, saved, failures } = outcome;
  expect(order).toEqual(order.map((_, at) => at));
  expect(new Set(names).size).toBe(names.length);
  for (const log of logs) expect(log).toEqual(saved);
  expect(failures).toEqual([]);
}

test(
  'no move a player was told about is lost while both come back within ten seconds',
  () =>
    assertProperty(
      'told moves are kept',
      fc.asyncProperty(
        evenings({ backWithinMs: PLAYERS_WAIT_MS / 2 - 1, asks: true }),
        async (evening) => {
          const outcome = await spendEvening(evening);
          expect(outcome.lost.players).toEqual([]);
          expectOneStory(outcome);
        }
      ),
      { numRuns: 300 }
    ),
  60_000
);

const inTurn: RoomRules = {
  decide: (state, command, person) =>
    person === (movesIn(state) % 2 === 0 ? 'alice' : 'bob')
      ? turns.decide(state, command, person)
      : {
          ok: false,
          error: { type: ROOM_ERROR_TYPE.conflict, reason: 'not your turn' },
        },
};

test(
  'no move of a game played in turn is lost to anybody, however late they come back',
  () =>
    assertProperty(
      'moves in turn are kept',
      fc.asyncProperty(
        evenings({ backWithinMs: 60_000, asks: false }),
        async (evening) => {
          const outcome = await spendEvening(evening, inTurn);
          expect(outcome.lost).toEqual({ players: [], watcher: [] });
          expectOneStory(outcome);
        }
      ),
      { numRuns: 300 }
    ),
  60_000
);
