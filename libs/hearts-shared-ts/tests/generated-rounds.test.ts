import { expect, test } from 'bun:test';
import {
  decodeHearts,
  type HeartsFormat,
} from '@libs/hearts-shared-ts/hearts-position';
import { heartsHands, heartsRules } from '@libs/hearts-shared-ts/hearts-rules';
import { present } from '@pkgs/assert-root-shared-ts/present';
import {
  createSeededRng,
  type SeededRng,
} from '@pkgs/uuid-shared-ts/seeded-rng';
import {
  handOf,
  newTable,
  pass,
  pendingPasses,
  play,
  type Table,
  turn,
} from './hearts-table';

import { referenceDeals } from './reference-deals';

const sides = ['white', 'black', 'red', 'blue'] as const;
const ranks = '23456789TJQKA';
const suit = (letter: string) => ranks.split('').map((rank) => rank + letter);
const deck = ['C', 'D', 'H', 'S'].flatMap(suit).sort();
const isHeart = (card: string) => card.endsWith('H');
const rank = (card: string) => ranks.indexOf(card.charAt(0)) + 2;

function points(card: string, format: HeartsFormat): number {
  if (card === 'QS') return format === 'spot' ? 25 : 13;
  if (!isHeart(card)) return 0;
  return format === 'spot' ? rank(card) : 1;
}

function choices(
  held: readonly string[],
  trick: readonly string[],
  first: boolean,
  broken: boolean
) {
  const lead = trick[0]?.charAt(1);
  const priority = (card: string) => {
    if (!lead) {
      if (first) return card === '2C' ? 1 : 0;
      return !broken && isHeart(card) ? 0 : 1;
    }
    if (card.endsWith(lead)) return 2;
    return first && points(card, 'classic') > 0 ? 0 : 1;
  };
  const best = Math.max(...held.map(priority));
  return held.filter((card) => priority(card) === best);
}

function winner(trick: readonly string[], leader: number) {
  const led = present(trick[0], 'opening card').charAt(1);
  for (const face of ranks.split('').reverse()) {
    const index = trick.indexOf(face + led);
    if (index >= 0) return (leader + index) % 4;
  }
  throw new Error('The trick has no card in the led suit');
}

function readHands(table: Table): string[][] {
  return sides.map((side) => handOf(table, side).match(/../g) ?? []);
}

function startDeal(
  table: Table,
  deal: number,
  rng: SeededRng,
  expected: { hidden: string; gifts?: string[][] }
) {
  expect(table.hidden).toBe(expected.hidden);
  const hands: string[][] = expected.hidden
    .split('|')
    .slice(1)
    .map((hand) => hand.match(/../g) ?? []);
  expect(readHands(table).map((hand) => hand.sort())).toEqual(
    hands.map((hand) => [...hand].sort())
  );
  expect(hands.flat().sort()).toEqual(deck);
  expect(hands.map((hand) => hand.length)).toEqual([13, 13, 13, 13]);
  const distance = present([1, 3, 2, 0][(deal - 1) % 4], 'pass direction');
  if (!distance) {
    expect(pendingPasses(table)).toEqual([]);
    return hands;
  }
  const gifts = hands.map((hand, seat) => {
    return Array.from({ length: 3 }, (_, n) => {
      const card = expected.gifts?.[seat]?.[n] ?? rng.pick(hand);
      expect(hand).toContain(card);
      hand.splice(hand.indexOf(card), 1);
      return card;
    });
  });
  const before = table.position;
  for (const seat of [2, 0, 3, 1] as const) {
    const gift = present(gifts[seat], 'pass selection');
    expect(pass(table, sides[seat], gift.join(''))).toBe(true);
    if (seat !== 1) expect(table.position).toBe(before);
    present(hands[(seat + distance) % 4], 'destination').push(...gift);
  }
  expect(readHands(table).map((hand) => hand.sort())).toEqual(
    hands.map((hand) => hand.sort())
  );
  return hands;
}

function checkChoices(
  table: Table,
  seat: number,
  held: string[],
  allowed: string[]
) {
  const side = present(sides[seat], 'next player');
  expect(turn(table)).toBe(side);
  const hand = handOf(table, side);
  expect([...(hand.match(/../g) ?? [])].sort()).toEqual([...held].sort());
  const proposed = heartsHands.proposals(table.position, hand);
  expect([...proposed].sort()).toEqual([...allowed].sort());
  for (const card of held) {
    const result = heartsHands.resolve(table.position, card, table.hidden);
    expect('action' in result).toBe(allowed.includes(card));
  }
  const foreign = present(
    deck.find((card) => !held.includes(card)),
    'card outside the hand'
  );
  expect(
    heartsHands.resolve(table.position, foreign, table.hidden)
  ).toHaveProperty('refusal');
}

function playDeal(
  table: Table,
  hands: string[][],
  format: HeartsFormat,
  rng: SeededRng
) {
  let leader = hands.findIndex((hand) => hand.includes('2C'));
  const taken = [0, 0, 0, 0];
  let broken = false;
  for (let round = 0; round < 13; round++) {
    const trick: string[] = [];
    for (let i = 0; i < 4; i++) {
      const seat = (leader + i) % 4;
      const hand = present(hands[seat], 'active hand');
      const allowed = choices(hand, trick, round === 0, broken);
      checkChoices(table, seat, hand, allowed);
      const card = rng.pick(allowed);
      expect(play(table, card)).toBe(true);
      hand.splice(hand.indexOf(card), 1);
      trick.push(card);
      broken ||= isHeart(card);
    }
    leader = winner(trick, leader);
    const penalty = trick.reduce(
      (total, card) => total + points(card, format),
      0
    );
    taken[leader] = present(taken[leader], 'trick winner') + penalty;
  }
  expect(hands.flat()).toEqual([]);
  const total = format === 'spot' ? 129 : 26;
  expect(taken.reduce((a, b) => a + b, 0)).toBe(total);
  return taken.includes(total)
    ? taken.map((n) => (n === total ? 0 : total))
    : taken;
}

function checkDeal(
  table: Table,
  scores: number[],
  added: number[],
  format: HeartsFormat
) {
  const after = present(decodeHearts(table.position), 'end of deal');
  expect(after.last).toEqual(added);
  expect(after.scores).toEqual(scores);
  expect(heartsRules.replay(table.actions, table.actions.length)).toBe(
    table.position
  );
  const done =
    format === 'single' ||
    Math.max(...scores) >= (format === 'spot' ? 500 : 100);
  const winners = sides.filter(
    (_, seat) => scores[seat] === Math.min(...scores)
  );
  const result =
    winners.length === 4 ? 'draw' : winners.length === 1 ? winners[0] : winners;
  expect(table.steps.at(-1)?.winner).toEqual(done ? result : null);
  expect(after.phase === 'done').toBe(done);
  if (done) {
    expect(readHands(table).flat()).toEqual([]);
    expect(play(table, '2C')).toBe(false);
  }
  return done;
}

function match(format: HeartsFormat, seed: number) {
  const rng = createSeededRng(seed);
  const initial = present(
    heartsRules.configuration?.apply(heartsRules.initial(), format),
    'table'
  );
  const tape = Array.from({ length: 55 }, () => rng.random());
  const forecast = referenceDeals(tape);
  let supplied = 0;
  const table = newTable(
    heartsHands.deal(initial, () =>
      present(tape[supplied++], 'no extra opening draws')
    ),
    initial
  );
  expect(supplied).toBe(tape.length);
  let scores = [0, 0, 0, 0];
  for (let deal = 1; deal <= 16; deal++) {
    const hands = startDeal(table, deal, rng, { hidden: forecast() });
    const added = playDeal(table, hands, format, rng);
    scores = scores.map((n, seat) => n + present(added[seat], 'deal score'));
    if (checkDeal(table, scores, added, format)) return;
  }
  throw new Error(
    'Sixteen deals necessarily put a seat past the scoring threshold'
  );
}

for (const format of ['classic', 'single', 'spot'] as const) {
  test.each([3, 71, 2026, 84319])(
    `${format} full match follows independent hands, tricks and scores for seed %i`,
    (seed) => {
      match(format, seed);
    }
  );
}

test('an all-heart hand can discard on the opening trick and a forced moon charges the other seats', () => {
  const target = ['C', 'D', 'S', 'H'].map(suit);
  const gifts = target.map((_, seat) =>
    present(target[(seat + 1) % 4], 'recipient').slice(0, 3)
  );
  const hands = target.map((hand, seat) =>
    [...hand.slice(3), ...present(gifts[seat], 'gift')].join('')
  );
  const hidden = ['1.2.3.4', ...hands].join('|');
  const rng = createSeededRng(25);
  for (const format of ['single', 'classic', 'spot'] as const) {
    const initial = present(
      heartsRules.configuration?.apply(heartsRules.initial(), format),
      'table'
    );
    const table = newTable(hidden, initial);
    const dealt = startDeal(table, 1, rng, { hidden, gifts });
    const added = playDeal(table, dealt, format, rng);
    const pot = format === 'spot' ? 129 : 26;
    expect(added).toEqual([0, pot, pot, pot]);
    checkDeal(table, added, added, format);
  }
});

test.each([0, 0.5, 1 - Number.EPSILON, 1])(
  'opening draws at %d yield the independently assigned cards and seed words',
  (value) => {
    const tape = Array.from({ length: 55 }, () => value);
    const expected = referenceDeals(tape);
    expect(heartsHands.deal(heartsRules.initial(), () => value)).toBe(
      expected()
    );
  }
);

test('an initial draw change sends the first club to another seat while conserving the entire deck', () => {
  const tape = Array.from({ length: 55 }, () => 1 - Number.EPSILON);
  const original = referenceDeals(tape)();
  tape[0] = 0;
  let draw = 0;
  const changed = heartsHands.deal(heartsRules.initial(), () =>
    present(tape[draw++], 'deck draw')
  );
  expect(changed).toBe(referenceDeals(tape)());
  expect(changed).not.toBe(original);
  expect(heartsHands.hand(original, 'white')).toContain('2C');
  expect(heartsHands.hand(changed, 'blue')).toContain('2C');
  expect(readHands(newTable(changed)).flat().sort()).toEqual(deck);
});
