import { beforeAll, describe, expect, test } from 'bun:test';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { assertProperty } from '@pkgs/property-shared-ts/assert-property';
import type {
  BotDifficulty,
  GameSide,
} from '@pkgs/turn-game-shared-ts/game-rules';
import fc from 'fast-check';
import { resolveProposal } from '../src/word-tiles-authority';
import {
  conserves,
  decodeHidden,
  encodeHidden,
  type HiddenState,
  handOf,
  nextRandom,
  privateRacks,
  type RandomState,
  recordRack,
  shuffled,
} from '../src/word-tiles-hidden';
import { finalScoring } from '../src/word-tiles-play';
import { decodePosition } from '../src/word-tiles-position';
import { scoringPlays } from '../src/word-tiles-review';
import {
  WORD_TILES_RULES,
  wordTilesBots,
  wordTilesHands,
} from '../src/word-tiles-rules';
import type { WordTilesSeatCount } from '../src/word-tiles-ruleset';
import { BLANK, TILES } from '../src/word-tiles-tiles';
import { hiddenWith, lexicon } from './word-tiles-fixtures';

beforeAll(async () => {
  await lexicon();
});

function seeded(seed: number): () => number {
  let state: RandomState = [seed >>> 0, 1, 2, 3];
  return () => {
    const step = nextRandom(state);
    state = step.state;
    return step.value;
  };
}

function boardAgrees(board: string, hidden: HiddenState): boolean {
  const onBoard = [...board].filter((c) => c !== '.');
  const letters = (s: string) =>
    [...s].map((c) => (c === c.toLowerCase() ? BLANK : c)).sort();
  const symbols = hidden.board
    .map((id) => present(TILES[id], 'tile').symbol)
    .sort();
  return JSON.stringify(letters(onBoard.join(''))) === JSON.stringify(symbols);
}

type Step = {
  readonly position: string;
  readonly hidden: string;
  readonly action: string;
};

function botGame(
  seats: WordTilesSeatCount,
  seed: number,
  difficulty: BotDifficulty
): readonly Step[] {
  const rules = WORD_TILES_RULES[seats];
  const random = seeded(seed);
  let position = rules.initial();
  let hidden = wordTilesHands.deal(position, random);
  let history = '';
  const steps: Step[] = [];
  for (let ply = 0; ply < 400; ply++) {
    const decoded = present(decodePosition(position), 'position');
    if (decoded.ended !== null) return steps;
    const side: GameSide = present(
      present(rules.sides, 'rules.sides')[decoded.turn],
      'side'
    );
    const hand = wordTilesHands.hand(hidden, side);
    const proposal = present(
      wordTilesBots.choose(position, difficulty, random, hand),
      'proposal'
    );
    const resolution = wordTilesHands.resolve(position, proposal, hidden);
    if ('refusal' in resolution)
      throw new Error(`${proposal}: ${resolution.refusal}`);
    const next = rules.play(position, resolution.action, history, []);
    if (next === null) throw new Error(`rules refused ${resolution.action}`);
    position = next.position;
    hidden = resolution.hidden;
    history = next.history;
    steps.push({ position, hidden, action: resolution.action });
  }
  throw new Error('the game did not finish in 400 turns');
}

function unseenDeal(
  state: HiddenState,
  mover: number,
  seed: number
): HiddenState {
  const unseen = [
    ...state.bag,
    ...state.racks.filter((_, s) => s !== mover).flat(),
  ];
  const mixed = shuffled(unseen, [seed >>> 0, 5, 6, 7]).ids;
  let cursor = 0;
  const take = (n: number) => mixed.slice(cursor, (cursor += n));
  return {
    ...state,
    racks: state.racks.map((r, s) => (s === mover ? r : take(r.length))),
    bag: take(state.bag.length),
  };
}

describe('whole games', () => {
  for (const seats of [2, 3, 4] as const)
    test(`bots finish a ${seats}-seat game, every tile always in exactly one place`, () => {
      const steps = botGame(seats, 1234 + seats, 'easy');
      for (const step of steps) {
        const hidden = present(decodeHidden(step.hidden, seats), 'hidden');
        expect(conserves(hidden)).toBe(true);
        const position = present(decodePosition(step.position), 'position');
        expect(boardAgrees(position.board, hidden)).toBe(true);
        expect(hidden.bag.length).toBe(position.bag);
        expect(hidden.racks.map((r) => r.length)).toEqual([...position.racks]);
      }
      const last = present(steps.at(-1), 'last step');
      const final = present(decodePosition(last.position), 'last position');
      expect(final.ended).not.toBeNull();
      const rules = WORD_TILES_RULES[seats];
      const actions = steps.map((s) => s.action);
      expect(rules.replay(actions, actions.length)).toBe(last.position);
      const plays = scoringPlays(final, actions);
      expect(plays.length).toBe(
        actions.filter((action) => action.startsWith('play:')).length
      );
      const settlement = finalScoring(final, last.action);
      for (const [seat, score] of settlement.entries()) {
        const total = plays.reduce(
          (sum, play) =>
            sum + (play.before.turn === seat ? play.score.total : 0),
          0
        );
        expect(total).toBe(score.before);
      }
    }, 60_000);

  test('the same deal and the same proposals decide alike', () => {
    expect(botGame(2, 99, 'medium')).toEqual(botGame(2, 99, 'medium'));
  }, 60_000);
});

describe('the authority', () => {
  test('a refused proposal leaves nothing changed and draws nothing', () => {
    const rules = WORD_TILES_RULES[2];
    const position = rules.initial();
    const hidden = wordTilesHands.deal(position, seeded(5));
    const racks = present(decodeHidden(hidden, 2), 'hidden').racks;
    const rack = present(racks[0], 'rack 0');
    const foreign = present(present(racks[1], 'rack 1')[0], 'foreign tile');
    assertProperty(
      'refusals are atomic',
      fc.property(
        fc.oneof(
          fc.string(),
          fc.constant(`swap:${foreign}`),
          fc.constant(`play:a1=${rack[0]}.b1=${rack[1]}`),
          fc.constant(`play:h8=${foreign}.i8=${rack[0]}`),
          fc.constant(`play:h8=${rack[0]}.h8=${rack[1]}`)
        ),
        (proposal) => {
          const before = hidden;
          const resolution = wordTilesHands.resolve(position, proposal, hidden);
          if ('refusal' in resolution) expect(hidden).toBe(before);
          else expect(proposal).toMatch(/^(pass|swap:|play:)/);
        }
      )
    );
  });
});

describe('hidden information', () => {
  test('what others see does not depend on tiles they cannot see', () => {
    const rules = WORD_TILES_RULES[3];
    const steps = botGame(3, 77, 'easy');
    assertProperty(
      'noninterference',
      fc.property(
        fc.integer({ min: 0, max: steps.length - 2 }),
        fc.integer({ min: 0, max: 0xffffffff }),
        (at, seed) => {
          const { position, hidden } = present(steps[at], 'step');
          const mover = present(decodePosition(position), 'position').turn;
          const state = present(decodeHidden(hidden, 3), 'hidden');
          const other = unseenDeal(state, mover, seed);
          const proposal = present(
            steps[at + 1],
            'next step'
          ).action.startsWith('play:')
            ? present(
                wordTilesBots.choose(
                  position,
                  'easy',
                  seeded(seed),
                  wordTilesHands.hand(
                    hidden,
                    present(present(rules.sides, 'rules.sides')[mover], 'side')
                  )
                ),
                'proposal'
              )
            : 'pass';
          const a = wordTilesHands.resolve(position, proposal, hidden);
          const b = wordTilesHands.resolve(
            position,
            proposal,
            encodeHidden(other)
          );
          if ('refusal' in a || 'refusal' in b)
            return expect('refusal' in a).toBe('refusal' in b);
          if (!a.action.includes(';end:')) expect(b.action).toBe(a.action);
        }
      ),
      { numRuns: 30 }
    );
  }, 60_000);
});

test('accepted turns archive only the acting seat’s pre-turn letters within the private hand limit', () => {
  const position = WORD_TILES_RULES[4].initial();
  const hidden = wordTilesHands.deal(position, seeded(29));
  const original = wordTilesHands.hand(hidden, 'white');
  const result = wordTilesHands.resolve(position, 'pass', hidden);
  if ('refusal' in result) throw new Error(result.refusal);
  const letters = original
    .split(',')
    .map((id) => TILES[Number(id)]?.symbol)
    .join('');
  expect(wordTilesHands.hand(result.hidden, 'white')).toBe(
    original + '|0|' + letters
  );
  expect(wordTilesHands.hand(result.hidden, 'red')).toBe(
    wordTilesHands.hand(hidden, 'red')
  );
  expect(result.action).toBe('pass');
});

test('four full private histories stay bounded and seat-specific after reconnect', () => {
  const initial = WORD_TILES_RULES[4].initial();
  let state = present(
    decodeHidden(wordTilesHands.deal(initial, seeded(5)), 4),
    'deal'
  );
  for (let turn = 0; turn < 248; turn++) state = recordRack(state, turn % 4);
  const encoded = encodeHidden(state);
  expect(encoded.length).toBeLessThanOrEqual(4096);
  const recovered = present(decodeHidden(encoded, 4), 'archive');
  for (let seat = 0; seat < 4; seat++) {
    const hand = handOf(recovered, seat);
    expect(hand.length).toBeLessThanOrEqual(512);
    expect(privateRacks(hand, seat)).toHaveLength(60);
    expect(privateRacks(hand, (seat + 1) % 4)).toEqual([]);
  }
});

for (const seats of [2, 3, 4] as const) {
  for (const [layout, size] of [
    ['mini', 11],
    ['modern', 15],
    ['super', 21],
  ] as const) {
    test(`${seats} seats replay ${layout} bot moves with their configured geometry`, () => {
      const rules = WORD_TILES_RULES[seats];
      const config = present(rules.configuration, 'settings');
      const start = present(config.apply(rules.initial(), layout), 'layout');
      expect(decodePosition(start)?.board).toHaveLength(size * size);
      const random = seeded(34);
      const hidden = wordTilesHands.deal(start, random);
      const proposal = present(
        wordTilesBots.choose(
          start,
          'medium',
          random,
          wordTilesHands.hand(hidden, 'white')
        ),
        'opening'
      );
      expect(proposal.startsWith('play:')).toBe(true);
      const resolved = wordTilesHands.resolve(start, proposal, hidden);
      if ('refusal' in resolved) throw new Error(resolved.refusal);
      const next = present(rules.play(start, resolved.action, '', []), 'play');
      expect(rules.replay([resolved.action], 0)).toBe(start);
      expect(rules.replay([resolved.action], 1)).toBe(next.position);
      expect(config.restart(next.position)).toBe(start);
      expect(config.apply(next.position, 'r1')).toBeNull();
      expect(rules.play(rules.initial(), resolved.action, '', [])).toBeNull();
    });
  }
}

// regression: word-tiles-shared-win-recorded-as-draw
test.each([2, 3, 4] as const)(
  'a %i-seat table reveals only penalties on the sixth pass and settles once',
  async (seats) => {
    const rules = WORD_TILES_RULES[seats];
    const words = await lexicon();
    const racks = ['QZJXKBC', 'AAAAAAA', 'EEEEEEE', 'DDDDIII'].slice(0, seats);
    const penalties = [47, 7, 7, 11].slice(0, seats);
    const hidden = encodeHidden(hiddenWith({ racks }));
    let position = rules.initial();
    const actions: string[] = [];
    for (let ply = 1; ply <= 6; ply++) {
      const decision = resolveProposal(position, 'pass', hidden, words);
      if (!decision.ok) throw new Error(decision.refusal);
      const final = ply === 6;
      const action = final ? 'pass;end:' + penalties.join(',') : 'pass';
      expect(decision.action).toBe(action);
      const revealed = present(decodeHidden(decision.hidden, seats), 'hidden');
      const { archive, ...rest } = revealed;
      const { archive: _none, ...original } = present(
        decodeHidden(hidden, seats),
        'original'
      );
      expect(rest).toEqual(original);
      expect(archive).toEqual(
        racks.map((rack, i) => (i === (ply - 1) % seats ? rack : ''))
      );
      expect(
        rules.play(
          position,
          final ? 'pass' : 'pass;end:' + penalties.join(','),
          '',
          actions
        )
      ).toBeNull();
      const next = rules.play(position, action, '', actions);
      if (!next) throw new Error(action);
      actions.push(action);
      position = next.position;
      const state = present(decodePosition(position), position);
      expect(state.turn).toBe((final ? 5 : ply) % seats);
      expect(state.scores).toEqual(
        penalties.map((cost) => (final ? -cost : 0))
      );
      expect(next.winner).toEqual(
        final ? (seats === 2 ? 'black' : ['black', 'red']) : null
      );
      expect(rules.replay(actions, ply)).toBe(position);
    }
    expect(rules.legal(position)).toEqual([]);
    expect(rules.play(position, 'pass', '', actions)).toBeNull();
    expect(resolveProposal(position, 'pass', hidden, words).ok).toBe(false);
  }
);

test.each([2, 3, 4] as const)(
  '%i-seat replay requires an exact ply and ignores actions beyond the requested prefix',
  (seats) => {
    const rules = WORD_TILES_RULES[seats];
    const start = rules.initial();
    const first = present(rules.play(start, 'pass', '', []), 'first pass');
    const second = present(
      rules.play(first.position, 'pass', first.history, ['pass']),
      'second pass'
    );
    const actions = ['pass', 'pass'];
    expect(rules.replay(actions, 0)).toBe(start);
    expect(rules.replay(actions, 1)).toBe(first.position);
    expect(rules.replay(actions, 2)).toBe(second.position);
    for (const ply of [-1, 0.5, 1.5, 3, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => rules.replay(actions, ply)).toThrow(
        'Invalid Word Tiles replay position'
      );
    }
    const corrupt = [...actions, 'not-a-turn'];
    expect(rules.replay(corrupt, 2)).toBe(second.position);
    expect(() => rules.replay(corrupt, 3)).toThrow('Word Tiles cannot replay');
  }
);
