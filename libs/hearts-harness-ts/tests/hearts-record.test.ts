import { expect, test } from 'bun:test';
import {
  SOUTH_VICTORY,
  SOUTH_VICTORY_LABELS,
} from '@libs/hearts-harness-ts/hearts-known-match';
import { readHeartsRecord } from '@libs/hearts-harness-ts/hearts-record-reading';
import { heartsRecord } from '@libs/hearts-shared-ts/hearts-game';
import { heartsRules } from '@libs/hearts-shared-ts/hearts-rules';

test('a Hearts record keeps the four participants, clock, outcome and move labels', () => {
  const names = ['Ada', 'Bo', 'Carlos', 'Dee'];
  const actions = ['pass:white', ...SOUTH_VICTORY.slice(1, 5)];
  const record = heartsRecord(
    heartsRules.replay(actions, actions.length),
    actions.join(' '),
    {
      participants: names.map((name) => ({ name, rating: null })),
      outcome: 'white',
      reason: 'resignation',
      timeControl: { daysPerMove: 3, minutes: 4320, incrementSeconds: 0 },
    }
  );
  const read = readHeartsRecord(record);
  expect(read.participants).toEqual(names);
  expect(read.clockChoice).toBe('3d');
  expect(read.result).toBe('white');
  expect(read.moves).toEqual(SOUTH_VICTORY_LABELS.slice(0, actions.length));
});
