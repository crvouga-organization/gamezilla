import { expect, test } from 'bun:test';
import type {
  GameRecordMetadata,
  GameSide,
} from '@platform/turn-game-shared/game-rules';
import { heartsRecord } from '@product/hearts-shared/hearts-game';
import {
  encodeHearts,
  initialHearts,
} from '@product/hearts-shared/hearts-position';
import { heartsRules } from '@product/hearts-shared/hearts-rules';
import { SUITS_DEAL } from './hearts-deals';
import { finished, newTable, playBots } from './hearts-table';

const metadata: GameRecordMetadata = {
  participants: ['A', 'B', 'C', 'D'].map((name) => ({ name, rating: null })),
  outcome: 'white',
  reason: null,
  timeControl: { minutes: 70, incrementSeconds: 2, daysPerMove: 0 },
};
const actions = ['pass:black', '2C', 'AC', 'KC', 'TC', '5D'];
const position = heartsRules.replay(actions, actions.length);
const history = actions.join(' ');
const time = (side: GameSide) => ({
  side,
  remainingMs: 3_723_004,
  spentMs: 50,
});
const annotation = '{[%clk 1:02:03.004] [%emt 0:00:00.050]}';

test('records include the time control and preserve card labels without turn times', () => {
  expect(heartsRecord(position, history, metadata)).toBe(
    '[Game "Hearts"]\n[Clock "70+2"]\n[South "A"]\n[West "B"]\n[North "C"]\n[East "D"]\n' +
      '[Result "South"]\n[Scores "0, 0, 0, 0"]\n\nCards passed left 2♣ A♣ K♣ 10♣ 5♦'
  );
});

test('a gap or wrong side leaves only that card blank and the trick winner leads next', () => {
  const record = heartsRecord(position, history, {
    ...metadata,
    turnTimes: [
      time('white'),
      time('black'),
      null,
      time('red'),
      time('white'),
      time('red'),
    ],
  });
  expect(record.split('\n').at(-1)).toBe(
    `Cards passed left 2♣ ${annotation} A♣ K♣ 10♣ ${annotation} 5♦ ${annotation}`
  );
});

test('invalid measurements and misaligned public histories omit clocks', () => {
  const invalid = [
    null,
    { ...time('black'), spentMs: -1 },
    { ...time('red'), remainingMs: Number.NaN },
    { ...time('blue'), spentMs: 0.5 },
    { ...time('white'), remainingMs: -1 },
    { ...time('red'), spentMs: Number.MAX_SAFE_INTEGER + 1 },
  ];
  for (const turnTimes of [invalid, [null, time('black')]]) {
    expect(heartsRecord(position, history, { ...metadata, turnTimes })).toBe(
      heartsRecord(position, history, metadata)
    );
  }
});

for (const format of ['classic', 'single', 'spot'] as const) {
  test(`${format} records every card through the last deal and skips simultaneous passes`, () => {
    const table = newTable(SUITS_DEAL, encodeHearts(initialHearts(format)));
    playBots(table, () => 0.43);
    expect(finished(table)).toBe(true);
    const turnTimes = table.steps.map((_, index) =>
      time(table.steps[index - 1]?.turn ?? 'white')
    );
    const record = heartsRecord(table.position, table.history, {
      ...metadata,
      turnTimes,
    });
    const expected = table.steps.map((step, index) =>
      table.actions[index]?.startsWith('pass:')
        ? step.label
        : `${step.label} ${annotation}`
    );
    expect(record.split('\n').at(-1)).toBe(expected.join(' '));
  });
}

test('a no-pass opening lead is timed from the initial position', () => {
  const action = '2C:np';
  const record = heartsRecord(heartsRules.replay([action], 1), action, {
    ...metadata,
    turnTimes: [time('white')],
  });
  expect(record.split('\n').at(-1)).toBe(`2♣ ${annotation}`);
});
