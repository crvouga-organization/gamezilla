import { expect, test } from 'bun:test';
import { chosenRoomDraws } from '../scripts/chosen-room-draws';

const ONE = 'space:one';
const TWO = 'space:two';

test('each room draws what was chosen for it, then draws at random again', async () => {
  const draws = chosenRoomDraws(() => 0.9);
  expect(draws.choose(ONE, [0.1, 0.2])).toBe(true);
  expect(draws.choose(TWO, [0.5])).toBe(true);
  const deal = async () => {
    const first = draws.random();
    await Promise.resolve();
    return [first, draws.random(), draws.random()];
  };
  const [one, two, elsewhere] = await Promise.all([
    draws.during(ONE, deal),
    draws.during(TWO, deal),
    deal(),
  ]);
  expect(one).toEqual([0.1, 0.2, 0.9]);
  expect(two).toEqual([0.5, 0.9, 0.9]);
  expect(elsewhere).toEqual([0.9, 0.9, 0.9]);
});

test('a later choice replaces what is left of an earlier one', () => {
  const draws = chosenRoomDraws(() => 0.9);
  draws.choose(ONE, [0.1, 0.2]);
  draws.choose(ONE, [0.3]);
  expect(draws.during(ONE, () => [draws.random(), draws.random()])).toEqual([
    0.3, 0.9,
  ]);
});

test.each([
  ['a draw outside the unit interval', ONE, [0.5, 1]],
  ['a draw that is no number', ONE, ['0.5']],
  ['something that is no list', ONE, { draws: [0.5] }],
  ['no room', '', [0.5]],
])('%s is refused', (_, topic, chosen) => {
  const draws = chosenRoomDraws(() => 0.9);
  expect(draws.choose(topic, chosen)).toBe(false);
  expect(draws.during(topic, draws.random)).toBe(0.9);
});
