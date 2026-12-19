import { expect, test } from 'bun:test';
import {
  dropDisc,
  encodeConnectFour,
  newConnectFour,
} from '@libs/connect-four-shared-ts/connect-four';
import { connectFourPresentation } from '../src/connect-four-presentation';

function variant(start: ReturnType<typeof newConnectFour>) {
  const label = connectFourPresentation.historyVariant?.(
    encodeConnectFour(start)
  );
  if (!label) throw new Error('Missing history variant');
  const next = dropDisc(start, 0);
  if (!next) throw new Error('Expected a legal opening move');
  expect(
    connectFourPresentation.historyVariant?.(encodeConnectFour(next))
  ).toBe(label);
  return label;
}

test('history distinguishes all 18 settings and keeps the same variant after a move', () => {
  const labels = new Set<string>();
  for (const mode of ['classic', 'pop-out'] as const) {
    for (const board of ['7x6', '8x7', '9x7-5'] as const) {
      for (const targetWins of [1, 2, 3] as const) {
        labels.add(variant(newConnectFour({ mode, board, targetWins })));
      }
    }
  }
  expect(labels.size).toBe(18);
  expect(labels.has('Classic · 7×6 · Connect 4 · Single game')).toBe(true);
  expect(labels.has('Pop Out · 8×7 · Connect 4 · Best of 3')).toBe(true);
  expect(labels.has('Pop Out · 9×7 · Connect 5 · Best of 5')).toBe(true);
});

test('replayed draws distinguish a series limit from single-game endings', () => {
  const { endingDescription, endingLabel, rulesDrawDescription } =
    connectFourPresentation;
  const draw = '611523561222603364514146102042630440033555';
  const classic = draw.split('').join(',') + ',';
  const pop = '0,1,p0,p1,'.repeat(21);
  for (const prefix of [
    'c4:2:c72:' + classic.repeat(7),
    'c4:2:p72:' + pop.repeat(7),
  ]) {
    expect(rulesDrawDescription?.(prefix + '2,0,3,0,6,6,4,0')).toBeUndefined();
    expect(rulesDrawDescription?.(prefix + '2,0,3,0,6,6,4,0,1')).toBe(
      'Round limit reached. Series drawn.'
    );
  }
  expect(endingLabel('round limit')).toBe('round limit');
  expect(endingDescription('round limit')).toBe(
    'Round limit reached. Series drawn.'
  );
  expect(rulesDrawDescription?.('c4:1:' + draw)).toBe(
    endingDescription('full board')
  );
  expect(rulesDrawDescription?.('c4:2:p71:' + pop.slice(0, -1))).toBe(
    endingDescription('move limit')
  );
  expect(rulesDrawDescription?.('c4:1:0010203')).toBeUndefined();
  expect(rulesDrawDescription?.('invalid')).toBeUndefined();
});
