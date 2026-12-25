import { beforeAll, expect, setDefaultTimeout, test } from 'bun:test';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { assertProperty } from '@pkgs/property-shared-ts/assert-property';
import fc from 'fast-check';
import {
  decodeHidden,
  encodeHidden,
  type HiddenState,
} from '../src/word-tiles-hidden';
import { decodePosition, encodePosition } from '../src/word-tiles-position';
import { WORD_TILES_RULES, wordTilesHands } from '../src/word-tiles-rules';
import type { WordTilesSeatCount } from '../src/word-tiles-ruleset';
import { tileSymbol } from '../src/word-tiles-tiles';
import { hiddenWith, lexicon } from './word-tiles-fixtures';

setDefaultTimeout(30_000);

const variants = [2, 3, 4] as const;
const sides = ['white', 'black', 'red', 'blue'] as const;

beforeAll(async () => {
  await lexicon();
});

test('a table cannot offer a move or a win to a different seat configuration', () => {
  for (const seats of variants) {
    const rules = WORD_TILES_RULES[seats];
    const initial = rules.initial();
    for (const side of sides) {
      expect(rules.canWin(initial, side)).toBe(sides.indexOf(side) < seats);
    }
    for (const other of variants) {
      if (seats === other) continue;
      const foreign = WORD_TILES_RULES[other].initial();
      expect(rules.recognizes(foreign)).toBe(false);
      expect(rules.play(foreign, 'pass', '', [])).toBeNull();
      expect(rules.legal(foreign)).toEqual([]);
      expect(rules.canWin(foreign, 'white')).toBe(false);
    }
  }
});

test('the sixth scoreless turn and an emptied rack cannot be forged or reopened', () => {
  for (const seats of variants) {
    const rules = WORD_TILES_RULES[seats];
    const start = present(decodePosition(rules.initial()), 'start');
    const empty = start.racks.map((n, seat) => (seat ? n : 0));
    for (const patch of [
      { racks: empty },
      { racks: empty, bag: 0 },
      { racks: empty, bag: 0, turn: 1, ended: 'out' },
      { racks: empty, bag: 0, scoreless: 6, ended: 'scoreless' },
      { racks: start.racks.map(() => 0), bag: 0, ended: 'out' },
      { scoreless: 6 },
      { scoreless: 5, ended: 'scoreless' },
      { ended: 'out' },
      { ended: 'out', bag: 0 },
      { ended: 'out', racks: start.racks.map(() => 0) },
    ] as const) {
      const forged = encodePosition({ ...start, ...patch });
      expect(rules.recognizes(forged)).toBe(false);
      expect(rules.legal(forged)).toEqual([]);
      expect(rules.play(forged, 'pass', '', [])).toBeNull();
    }
  }
});

const faces = [
  ...'AAAAAAAAABBCCDDDDEEEEEEEEEEEEFFGGGHHIIIIIIIIIJKLLLLMMNNNNNNOOOOOOOOPPQRRRRRRSSSSTTTTTTUUUUVVWWXYYZ??',
];
const points = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ?'].map(
  (symbol, i) =>
    [
      symbol,
      [
        1, 3, 3, 2, 1, 4, 2, 4, 1, 8, 5, 1, 3, 1, 1, 3, 10, 1, 1, 1, 1, 4, 4, 8,
        4, 10, 0,
      ][i],
    ] as const
);
const values = new Map(points);
const inventory = Array.from({ length: 100 }, (_, i) => i);

function rackPoints(rack: readonly number[]) {
  return rack.reduce(
    (sum, id) =>
      sum + present(values.get(present(faces[id], 'letter')), 'points'),
    0
  );
}

function checkTransfer(
  before: HiddenState,
  received: HiddenState,
  seat: number,
  turn: Turn
) {
  const rack = present(before.racks[seat], 'active rack');
  const turns = (before.archive?.[seat] ?? '').split('.').filter(Boolean);
  const archive = before.racks.map((_, i) =>
    i === seat
      ? [...turns, rack.map(tileSymbol).join('')].join('.')
      : (before.archive?.[i] ?? '')
  );
  expect(received.archive).toEqual(archive);
  const { archive: _past, ...after } = received;
  const { archive: _recorded, ...unchanged } = before;
  const replacement = before.bag.slice(0, turn.tiles.length);
  const remaining = rack.filter((id) => !turn.tiles.includes(id));
  const racks = before.racks.map((held, i) =>
    i === seat ? [...remaining, ...replacement] : held
  );
  expect(after.racks).toEqual(racks);
  const rest = before.bag.slice(turn.tiles.length);
  if (turn.gain) {
    expect(after.board).toEqual([...before.board, ...turn.tiles]);
    expect(after.bag).toEqual(rest);
    expect(after.rng).toEqual(before.rng);
  } else if (turn.tiles.length) {
    expect(after.board).toEqual(before.board);
    expect([...after.bag].sort((a, b) => a - b)).toEqual(
      [...rest, ...turn.tiles].sort((a, b) => a - b)
    );
  } else expect(after).toEqual(unchanged);
  expect(
    [...after.board, ...after.bag, ...after.racks.flat()].sort((a, b) => a - b)
  ).toEqual(inventory);
}

type Turn = {
  proposal: string;
  action: string;
  tiles: readonly number[];
  gain: number;
};
function choose(
  rack: readonly number[],
  index: number,
  blank: boolean,
  sample: number
): Turn {
  if (index === 0) {
    const tiles = rack.slice(0, 3);
    return {
      proposal: `play:g8=${tiles[0]}.h8=${tiles[1]}${blank ? 'A' : ''}.i8=${tiles[2]}`,
      action: blank ? 'play:g8C.h8a.i8T' : 'play:g8C.h8A.i8T',
      tiles,
      gain: blank ? 8 : 10,
    };
  }
  if (index === 1)
    return {
      proposal: `play:j8=${rack[0]}`,
      action: 'play:j8S',
      tiles: rack.slice(0, 1),
      gain: blank ? 7 : 8,
    };
  if (index < 0 || !sample)
    return { proposal: 'pass', action: 'pass', tiles: [], gain: 0 };
  const tiles = rack.slice(-sample);
  return {
    proposal: 'swap:' + tiles.join('.'),
    action: 'swap:' + tiles.length,
    tiles,
    gain: 0,
  };
}

function resolve(
  position: string,
  hidden: HiddenState,
  seat: number,
  turn: Turn
) {
  const encoded = encodeHidden(hidden);
  const other = (seat + 1) % hidden.racks.length;
  const foreign = present(hidden.racks[other], 'foreign rack')[0];
  expect(wordTilesHands.resolve(position, `swap:${foreign}`, encoded)).toEqual({
    refusal: 'not your tiles',
  });
  const decision = wordTilesHands.resolve(position, turn.proposal, encoded);
  if ('refusal' in decision) throw new Error(decision.refusal);
  const next = present(
    decodeHidden(decision.hidden, hidden.racks.length),
    'next deal'
  );
  checkTransfer(hidden, next, seat, turn);
  return { hidden: next, action: decision.action };
}

function initialRacks(seats: WordTilesSeatCount, lead: number, blank: boolean) {
  const resources = [
    blank ? 'C?TXYQZ' : 'CATXYQZ',
    'SNAEIOU',
    'DDDDBGG',
    'EEEEEAA',
  ];
  return Array.from({ length: seats }, (_, i) =>
    present(resources[(i - (lead % seats) + seats) % seats], 'rack')
  );
}

function winner(expected: number[]) {
  const best = Math.max(...expected);
  const top = sides.filter((_, seat) => expected[seat] === best);
  if (top.length === expected.length) return 'draw';
  return top.length > 1 ? top : present(top[0], 'leader');
}

function boardAfter(index: number, blank: boolean) {
  const word =
    index < 0 ? '' : (blank ? 'CaT' : 'CAT') + (index > 0 ? 'S' : '');
  return '.'.repeat(111) + word + '.'.repeat(114 - word.length);
}

function run(
  seats: WordTilesSeatCount,
  lead: number,
  blank: boolean,
  samples: number[]
) {
  const rules = WORD_TILES_RULES[seats];
  const racks = initialRacks(seats, lead, blank);
  let hidden = hiddenWith({ racks });
  let position = rules.initial();
  const actions: string[] = [];
  const scores = racks.map(() => 0);
  for (let index = -lead; index < 8; index++) {
    const seat = actions.length % seats;
    const rack = present(hidden.racks[seat], 'rack');
    const turn = choose(rack, index, blank, samples[index - 2] ?? 0);
    const next = resolve(position, hidden, seat, turn);
    hidden = next.hidden;
    const end = index === 7;
    const costs = hidden.racks.map(rackPoints);
    expect(next.action).toBe(
      turn.action + (end ? ';end:' + costs.join(',') : '')
    );
    const played = present(
      rules.play(position, next.action, actions.join(' '), actions),
      'played'
    );
    actions.push(next.action);
    position = played.position;
    scores[seat] = present(scores[seat], 'score') + turn.gain;
    const expected = scores.map((n, i) =>
      end ? n - present(costs[i], 'cost') : n
    );
    const decoded = present(decodePosition(position), 'position');
    expect(decoded.scores).toEqual(expected);
    expect(decoded.board).toBe(boardAfter(index, blank));
    expect(decoded.bag).toBe(hidden.bag.length);
    expect(decoded.racks).toEqual(racks.map(() => 7));
    expect(decoded.scoreless).toBe(
      index < 0 ? actions.length : Math.max(0, index - 1)
    );
    expect(decoded.ended).toBe(end ? 'scoreless' : null);
    expect(decoded.turn).toBe(end ? seat : actions.length % seats);
    expect(played.turn).toBe(present(sides[decoded.turn], 'side'));
    expect(played.history).toBe(actions.join(' '));
    expect(rules.replay(actions, actions.length)).toBe(position);
    expect(played.winner).toEqual(end ? winner(expected) : null);
  }
  expect(rules.legal(position)).toEqual([]);
  expect(
    wordTilesHands.resolve(position, 'pass', encodeHidden(hidden))
  ).toEqual({ refusal: 'the game is over' });
  expect(() =>
    rules.replay([...actions, 'pass'], actions.length + 1)
  ).toThrow();
}

for (const seats of variants)
  test(`${seats} seats preserve private tile ownership, replacement order, scores and settlement`, () => {
    assertProperty(
      'Word Tiles mixed rounds ' + seats,
      fc.property(
        fc.integer({ min: 0, max: 5 }),
        fc.boolean(),
        fc.array(fc.integer({ min: 0, max: 7 }), {
          minLength: 6,
          maxLength: 6,
        }),
        (lead, blank, samples) => run(seats, lead, blank, samples)
      ),
      {
        numRuns: 30,
        examples: [
          [0, false, [1, 0, 7, 3, 4, 0]],
          [5, true, [0, 7, 0, 2, 1, 6]],
        ],
      }
    );
  });
