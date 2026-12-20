import { expect, test } from 'bun:test';
import { decodeHearts } from '@libs/hearts-shared-ts/hearts-position';
import { trickResponses } from '@libs/hearts-shared-ts/hearts-responses';
import { heartsRules } from '@libs/hearts-shared-ts/hearts-rules';
import { present } from '@pkgs/assert-root-shared-ts/present';

function table(actions: string[]) {
  return present(
    decodeHearts(heartsRules.replay(actions, actions.length)),
    'table'
  );
}

test('a response respects the turn, first-trick restrictions and mandatory follows', () => {
  const first = table(['pass:white', '2C']);
  expect(trickResponses(first, 0, ['4C'])).toEqual([]);
  expect(trickResponses(first, 1, ['4C', 'AH', '3D'])).toEqual([
    {
      card: '4C',
      winner: 1,
      ahead: true,
      points: 0,
      penalty: 0,
      complete: false,
    },
  ]);
  expect(trickResponses(first, 1, ['QS', 'AH', '3D'])).toEqual([
    {
      card: '3D',
      winner: 0,
      ahead: false,
      points: 0,
      penalty: 0,
      complete: false,
    },
  ]);
  expect(
    trickResponses(table(['pass:white', '2C', '4C', '5C', 'AC']), 3, ['AD'])
  ).toEqual([]);
});

for (const spot of [false, true]) {
  test(`${spot ? 'Spot' : 'Classic'} counts the proposed heart and only revealed cards`, () => {
    const start = [
      spot ? 'pass:white:spot' : 'pass:white',
      '2C',
      '4C',
      'KC',
      'AC',
      '6D',
      'KD',
      'QS',
    ];
    const game = table(start);
    expect(trickResponses(game, 2, ['AH'])).toEqual([
      {
        card: 'AH',
        winner: 0,
        ahead: false,
        points: spot ? 39 : 14,
        penalty: spot ? 14 : 1,
        complete: true,
      },
    ]);
    const next = table([...start, 'AH', '9H']);
    expect(trickResponses(next, 1, ['JH', '8H', 'AS'])).toEqual([
      {
        card: 'JH',
        winner: 1,
        ahead: true,
        points: spot ? 20 : 2,
        penalty: spot ? 11 : 1,
        complete: false,
      },
      {
        card: '8H',
        winner: 0,
        ahead: false,
        points: spot ? 17 : 2,
        penalty: spot ? 8 : 1,
        complete: false,
      },
    ]);
  });
}
