import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { createSeededRng } from '@platform/uuid-shared/seeded-rng';
import {
  cardPoints,
  JACK_OF_DIAMONDS,
  QUEEN_OF_SPADES,
} from '@product/hearts-shared/card-values';
import { type Card, DECK } from '@product/hearts-shared/hearts-cards';
import {
  decodeHearts,
  encodeHearts,
  type HeartsPosition,
  initialHearts,
  positionRules,
} from '@product/hearts-shared/hearts-position';
import { heartsRules } from '@product/hearts-shared/hearts-rules';
import { moonShot, seatToPlay } from '@product/hearts-shared/hearts-tricks';
import {
  applyHeartsChoice,
  DEFAULT_HEARTS_RULES,
  encodeHeartsRules,
  type HeartsRulesConfig,
  parseHeartsRules,
} from '@product/hearts-shared/hearts-variants';
import {
  canClaimRemainingTricks,
  cardRefusal,
  heartsBroken,
  legalCards,
} from '@product/hearts-shared/legal-play';
import { computeDealScores, takenPoints } from '@product/hearts-shared/scoring';
import { SUITS_DEAL } from './hearts-deals';
import { finished, newTable, playBots } from './hearts-table';

const setup = present(heartsRules.configuration, 'Hearts table options');
const classic = heartsRules.initial();

function configure(choices: readonly string[]): string {
  let position = classic;
  for (const choice of choices)
    position = present(
      setup.apply(position, choice),
      `apply ${choice} to ${position}`
    );
  return position;
}

function moonSweepPlays(): readonly Card[] {
  const plays: Card[] = ['2C', '3C', '4C', 'AC'];
  const used = new Set<Card>(plays);
  const rest = DECK.filter((c) => !used.has(c));
  const pool = (['C', 'D', 'S', 'H'] as const).flatMap((suit) =>
    rest.filter((c) => c.endsWith(suit))
  );
  for (let trick = 0; trick < 12; trick++) {
    const chunk = pool.slice(trick * 4, trick * 4 + 4);
    const highest = present(chunk.at(-1), 'highest');
    plays.push(highest, ...chunk.slice(0, 3));
  }
  return plays;
}

const SUN_SWEEP_PLAYS: readonly Card[] = [
  '2C',
  '3C',
  '4C',
  'AC',
  'KC',
  '5C',
  '6C',
  '7C',
  'QC',
  '8C',
  '9C',
  'TC',
  'JC',
  '2D',
  '3D',
  '4D',
  'AD',
  '5D',
  '6D',
  '7D',
  'KD',
  '8D',
  '9D',
  'TD',
  'QD',
  'JD',
  '2S',
  '3S',
  'AS',
  '4S',
  '5S',
  '6S',
  'KS',
  '7S',
  '8S',
  '9S',
  'QS',
  'TS',
  'JS',
  '2H',
  'AH',
  '3H',
  '4H',
  '5H',
  'KH',
  '6H',
  '7H',
  '8H',
  'QH',
  '9H',
  'TH',
  'JH',
];

test('variant tags encode canonically, parse bijectively, and combine across options', () => {
  const combined = configure([
    'quick',
    'jd:on',
    'moon:choice',
    'sun:on',
    'pass:none',
    'rules:open',
  ]);
  const decoded = present(decodeHearts(combined), 'combined position');
  expect(positionRules(decoded)).toEqual({
    format: 'quick',
    jackOfDiamonds: true,
    moon: 'choice',
    shootTheSun: true,
    passing: 'none',
    breaking: 'open',
  });
  expect(decoded.phase).toBe('play');
  expect(decoded.lead).toBe(0);
  expect(encodeHearts(decoded)).toBe(combined);
  expect(setup.restart(combined)).toBe(combined);
  expect(parseHeartsRules('np.quick')).toBeNull();
  expect(parseHeartsRules('classic')).toBeNull();
  expect(encodeHeartsRules(DEFAULT_HEARTS_RULES)).toBe('');
  expect(applyHeartsChoice(DEFAULT_HEARTS_RULES, 'unknown')).toBeNull();
});

test('Jack of Diamonds (-10 / Omnibus) scores -10 and allows negative cumulative scores', () => {
  const jdRules: HeartsRulesConfig = {
    ...DEFAULT_HEARTS_RULES,
    jackOfDiamonds: true,
  };
  expect(cardPoints(JACK_OF_DIAMONDS, jdRules)).toBe(-10);
  expect(cardPoints(JACK_OF_DIAMONDS, DEFAULT_HEARTS_RULES)).toBe(0);
  const trickWithJd = encodeHearts({
    rules: jdRules,
    deal: 1,
    phase: 'play',
    scores: [0, 0, 0, 0],
    lead: 0,
    plays: ['2C', '3C', '4C', '5C', '2D', '3D', '4D', 'JD'],
    last: null,
  });
  const decoded = present(decodeHearts(trickWithJd), 'jd trick');
  expect(takenPoints(decoded)).toEqual([0, 0, -10, 0]);
  const negativeNext = encodeHearts({
    rules: jdRules,
    deal: 2,
    phase: 'pass',
    scores: [13, 13, 0, -10],
    lead: null,
    plays: [],
    last: [13, 13, 0, -10],
  });
  expect(decodeHearts(negativeNext)?.scores).toEqual([13, 13, 0, -10]);
});

test('Shoot the Moon (+26 / -26) and Shoot the Sun (+52 / -52) combine with Omnibus J♦', () => {
  const sweep = moonSweepPlays();
  expect(sweep).toHaveLength(52);
  const moonPos = {
    rules: { ...DEFAULT_HEARTS_RULES, shootTheSun: false },
    deal: 1,
    phase: 'play' as const,
    scores: [0, 0, 0, 0],
    lead: 1 as const,
    plays: sweep,
    last: null,
  };
  expect(moonShot(moonPos)).toEqual({ kind: 'moon', shooter: 0 });
  expect(computeDealScores(moonPos, 'add')).toEqual([0, 26, 26, 26]);
  expect(computeDealScores(moonPos, 'sub')).toEqual([-26, 0, 0, 0]);

  const sunPos = {
    rules: {
      ...DEFAULT_HEARTS_RULES,
      shootTheSun: true,
      jackOfDiamonds: true,
    },
    deal: 1,
    phase: 'play' as const,
    scores: [0, 0, 0, 0],
    lead: 1 as const,
    plays: SUN_SWEEP_PLAYS,
    last: null,
  };
  expect(moonShot(sunPos)).toEqual({ kind: 'sun', shooter: 0 });
  expect(computeDealScores(sunPos, 'add')).toEqual([-10, 52, 52, 52]);
  expect(computeDealScores(sunPos, 'sub')).toEqual([-62, 0, 0, 0]);
});

test('Player Choice Shoot the Moon transitions through phase moon and replays cleanly', () => {
  const choiceRules: HeartsRulesConfig = {
    ...DEFAULT_HEARTS_RULES,
    format: 'single',
    moon: 'choice',
  };
  const sweep = moonSweepPlays();
  const beforeLast = encodeHearts({
    format: 'single',
    rules: choiceRules,
    deal: 1,
    phase: 'play',
    scores: [0, 0, 0, 0],
    lead: 1,
    plays: sweep.slice(0, 51),
    last: null,
  });
  const lastCard = present(sweep[51], 'last card');
  const step = present(
    heartsRules.play(beforeLast, lastCard, '', []),
    '52nd play enters moon choice'
  );
  expect(decodeHearts(step.position)?.phase).toBe('moon');
  expect(step.turn).toBe('white');
  expect(heartsRules.legal(step.position)).toEqual(['moon:add', 'moon:sub']);
  const choseSub = present(
    heartsRules.play(step.position, 'moon:sub', step.history, [lastCard]),
    'shooter subtracts 26'
  );
  const done = present(decodeHearts(choseSub.position), 'done position');
  expect(done.phase).toBe('done');
  expect(done.scores).toEqual([-26, 0, 0, 0]);
  expect(choseSub.winner).toBe('white');
});

test('Queen of Spades breaks Hearts and Points on Trick 1 rules enforce accurately', () => {
  const qBreaksPos = present(
    decodeHearts(
      encodeHearts({
        rules: { ...DEFAULT_HEARTS_RULES, breaking: 'qbreaks' },
        deal: 1,
        phase: 'play',
        scores: [0, 0, 0, 0],
        lead: 0,
        plays: ['2C', '3C', '4C', '5C', '2S', 'QS', '4S', '5S'],
        last: null,
      })
    ),
    'qbreaks'
  );
  expect(heartsBroken(qBreaksPos)).toBe(true);
  const leader = present(seatToPlay(qBreaksPos), 'leader');
  expect(cardRefusal(qBreaksPos, leader, ['2H', '3D'], '2H')).toBeNull();

  const t1PointsPos = present(
    decodeHearts(
      encodeHearts({
        rules: { ...DEFAULT_HEARTS_RULES, breaking: 't1points' },
        deal: 1,
        phase: 'play',
        scores: [0, 0, 0, 0],
        lead: 0,
        plays: ['2C'],
        last: null,
      })
    ),
    't1points'
  );
  expect(legalCards(t1PointsPos, 1, [QUEEN_OF_SPADES, 'AH', '2D'])).toEqual([
    QUEEN_OF_SPADES,
    'AH',
    '2D',
  ]);
  expect(
    cardRefusal(t1PointsPos, 1, [QUEEN_OF_SPADES, '2D'], QUEEN_OF_SPADES)
  ).toBeNull();
});

test('whoever leads a rotating first trick hears one reason for every card held back', () => {
  const start = present(heartsRules.matchedInitial?.(), 'matched start');
  const matched = present(decodeHearts(start), 'matched position');
  const leader = present(seatToPlay(matched), 'leader');
  const hand = ['3C', QUEEN_OF_SPADES, '2H', 'AH'] as const;
  const reasons = (position: HeartsPosition) =>
    hand.map((card) => cardRefusal(position, leader, hand, card));
  const noPoints = 'no points on the first trick';
  expect(reasons(matched)).toEqual([null, noPoints, noPoints, noPoints]);
  const pointsAllowed: HeartsPosition = {
    ...matched,
    rules: { ...positionRules(matched), breaking: 't1points' },
  };
  const unbroken = 'hearts not broken';
  expect(reasons(pointsAllowed)).toEqual([null, null, unbroken, unbroken]);
  const open: HeartsPosition = {
    ...matched,
    rules: { ...positionRules(matched), breaking: 'open' },
  };
  expect(reasons(open)).toEqual([null, null, unbroken, unbroken]);
  const onlyPoints = [QUEEN_OF_SPADES, 'AH'] as const;
  expect(legalCards(matched, leader, onlyPoints)).toEqual([QUEEN_OF_SPADES]);
  expect(cardRefusal(matched, leader, onlyPoints, 'AH')).toBe(unbroken);
});

test('No Passing plays full multi-deal games with bots and replays deterministically', () => {
  const start = configure(['quick', 'pass:none', 'jd:on', 'moon:choice']);
  const rng = createSeededRng(42);
  const hands = present(heartsRules.hands, 'hands');
  const table = newTable(hands.deal(start, rng.random), start);
  expect(decodeHearts(table.position)?.phase).toBe('play');
  playBots(table, rng.random);
  expect(finished(table)).toBe(true);
  expect(table.actions[0]).toMatch(/^2C:quick\.jd\.mchoice\.np$/);
  expect(heartsRules.replay(table.actions, 0)).toBe(start);
  expect(heartsRules.replay(table.actions, table.actions.length)).toBe(
    table.position
  );
  expect(
    heartsRules.moves(table.position, table.history, table.actions).at(-1)
      ?.after
  ).toBe(table.position);
});

test('Quick 50-point game finishes when any player reaches 50', () => {
  const start = configure(['quick']);
  const table = newTable(SUITS_DEAL, start);
  playBots(table, () => 0.37);
  expect(finished(table)).toBe(true);
  const final = present(decodeHearts(table.position), 'quick final');
  expect(Math.max(...final.scores)).toBeGreaterThanOrEqual(50);
  expect(table.steps.at(-1)?.reason).toBe('quick score');
});

test('canClaimRemainingTricks detects guaranteed sweeps and rejects non-guaranteed hands', () => {
  const base = initialHearts('classic');
  const excluded = new Set<Card>([
    'AS',
    'KS',
    'QS',
    'JS',
    'AH',
    'KH',
    'QH',
    'JH',
    '2S',
    '3S',
    '2H',
    '3H',
  ]);
  const others = DECK.filter(
    (c) => !excluded.has(c) && !['2C', '3C', '4C', '5C'].includes(c)
  );
  const plays: Card[] = ['2C', '3C', '4C', '5C', ...others];
  const ready = {
    ...base,
    phase: 'play' as const,
    lead: 0 as const,
    plays,
  };
  const leader = present(seatToPlay(ready), 'leader');
  expect(canClaimRemainingTricks(ready, leader, ['AS', 'KS', 'AH'])).toBe(true);
  expect(canClaimRemainingTricks(ready, leader, ['QS', '2S', 'AH'])).toBe(
    false
  );
});

test('rotating opening seats survive passing, hold deals and replay', () => {
  for (const pass of ['pass:none', 'pass:cycle']) {
    const table = newTable(
      SUITS_DEAL,
      configure(['quick', 'lead:rotate', pass])
    );
    playBots(table, createSeededRng(42).random, { difficulty: 'hard' });
    expect(finished(table)).toBe(true);
    for (const step of table.steps) {
      const state = present(decodeHearts(step.position), 'state');
      if (state.phase === 'play')
        expect(Number(state.lead)).toBe((state.deal - 1) % 4);
    }
    expect(heartsRules.replay(table.actions, table.actions.length)).toBe(
      table.position
    );
  }
});

test('only a guaranteed leader may claim and the public action scores all cards', () => {
  const hands = present(heartsRules.hands, 'hands');
  const start =
    'hearts:1:play:0,0,0,0:0:2C2D2S2H3C3D3S3H4C4D4S4H5C5D5S5H6C6D6S6H7C7D7S7H8C8D8S8H9C9D9S9HTCTDTSTHJCJDJSJHQCQDQSQH:-:single.mchoice.sun.np.open';
  const result = hands.resolve(start, 'claim', '1.2.3.4|KCAC|KDAD|KSAS|KHAH');
  if (!('action' in result)) throw new Error(result.refusal);
  const next = present(
    heartsRules.play(start, result.action, '', []),
    'claimed'
  );
  expect(decodeHearts(next.position)?.phase).toBe('moon');
  expect(result.hidden).toBe('1.2.3.4||||');
  expect(
    hands.resolve(start, 'claim', '1.2.3.4|KCKD|ACAD|KSAS|KHAH')
  ).toHaveProperty('refusal');
});

test('one to four cards per pass survive bot play, custom targets and replay', () => {
  for (const count of [1, 2, 3, 4]) {
    const start = configure(['p' + String(count), 'g37']);
    const hands = present(heartsRules.hands, 'hands');
    const commit = present(hands.commit, 'pass');
    const held = hands.hand(SUITS_DEAL, 'white');
    expect(
      commit.accept(start, 'white', held, held.slice(0, count * 2))
    ).toHaveProperty('commitment');
    expect(
      commit.accept(start, 'white', held, held.slice(0, count * 2 + 2))
    ).toHaveProperty('refusal');
    const table = newTable(SUITS_DEAL, start);
    playBots(table, createSeededRng(count).random, {
      difficulty: count === 1 ? 'easy' : 'hard',
    });
    const last = present(decodeHearts(table.position), 'finished game');
    expect(Math.max(...last.scores)).toBeGreaterThanOrEqual(37);
    expect(finished(table)).toBe(true);
    expect(heartsRules.replay(table.actions, table.actions.length)).toBe(
      table.position
    );
    expect(setup.restart(table.position)).toBe(start);
  }
  for (const bad of ['p0', 'p5', 'g0', 'g1000', 'g01'])
    expect(setup.apply(classic, bad)).toBeNull();
  expect(configure(['g37', 'quick'])).toBe(configure(['quick']));
});

test('the matched preset deals four private hands and completes without commitments', () => {
  const start = present(heartsRules.matchedInitial, 'queue')();
  const hands = present(heartsRules.hands, 'hands');
  const rng = createSeededRng(27);
  const table = newTable(hands.deal(start, rng.random), start);
  expect(hands.commit?.sides(start)).toEqual([]);
  playBots(table, rng.random);
  expect(table.actions.some((a) => a.startsWith('pass:'))).toBe(false);
  expect(finished(table)).toBe(true);
  expect(heartsRules.replay(table.actions, table.actions.length)).toBe(
    table.position
  );
});

// regression: rated-hearts-move-list-empty
test('a public game lists every card from its saved record, with who played it', () => {
  const start = present(heartsRules.matchedInitial, 'queue')();
  const hands = present(heartsRules.hands, 'hands');
  const rng = createSeededRng(27);
  const table = newTable(hands.deal(start, rng.random), start);
  playBots(table, rng.random, { limit: 60 });
  const moves = heartsRules.moves(table.position, table.history, []);
  expect(moves).toEqual(
    heartsRules.moves(table.position, table.history, table.actions)
  );
  expect(moves).toHaveLength(60);
  expect(moves[0]?.before).toBe(start);
  expect(moves.map((move) => move.side)).toEqual([
    'white',
    ...table.steps.slice(0, -1).map((step) => step.turn),
  ]);
  expect(heartsRules.moves(start, '', [])).toEqual([]);
});

test('a one-point target is independent of points on the opening trick', () => {
  expect(parseHeartsRules('t1')?.target).toBeUndefined();
  const start = configure(['g1', 'rules:t1points']);
  const rules = positionRules(present(decodeHearts(start), 'one-point game'));
  expect(rules.target).toBe(1);
  expect(rules.breaking).toBe('t1points');
});

test('a Player Choice moon that leaves lowest scores level names every tied seat', () => {
  const choiceRules: HeartsRulesConfig = {
    ...DEFAULT_HEARTS_RULES,
    format: 'classic',
    moon: 'choice',
  };
  const sweep = moonSweepPlays();
  const beforeLast = encodeHearts({
    format: 'classic',
    rules: choiceRules,
    deal: 1,
    phase: 'play',
    scores: [60, 34, 74, 74],
    lead: 1,
    plays: sweep.slice(0, 51),
    last: null,
  });
  const lastCard = present(sweep[51], 'last card');
  const step = present(
    heartsRules.play(beforeLast, lastCard, '', []),
    '52nd play enters moon choice'
  );
  const choseSub = present(
    heartsRules.play(step.position, 'moon:add', step.history, [lastCard]),
    'shooter adds 26 to opponents into a two-way tie'
  );
  expect(present(decodeHearts(choseSub.position), 'done').scores).toEqual([
    60, 60, 100, 100,
  ]);
  expect(choseSub.winner).toEqual(['white', 'black']);
});
