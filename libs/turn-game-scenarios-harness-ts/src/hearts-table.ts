import { present } from '@pkgs/assert-root-shared-ts/present';
import { isPoint, rank, suit } from './cards';
import type { Verdict } from './referee';

export const SEATS = ['white', 'black', 'red', 'blue'] as const;
const TO_THE = [1, 3, 2, 0] as const;

export type HouseRules = {
  readonly target: number;
  readonly single: boolean;
  readonly spot: boolean;
  readonly reason: string;
  readonly passes: boolean;
  readonly passed: number;
  readonly rotates: boolean;
  readonly jack: boolean;
  readonly moon: 'add' | 'sub' | 'choice';
  readonly sun: boolean;
  readonly queenBreaks: boolean;
  readonly pointsFirst: boolean;
  readonly tiesPlayOn: boolean;
};

export type HeartsTable = {
  readonly rules: HouseRules;
  readonly deal: number;
  readonly phase: 'pass' | 'play' | 'moon' | 'done';
  readonly scores: readonly number[];
  readonly last: readonly number[] | null;
  readonly hands: readonly (readonly string[])[];
  readonly seat: number;
  readonly trick: readonly string[];
  readonly tricks: number;
  readonly broken: boolean;
  readonly taken: readonly (readonly string[])[];
  readonly won: readonly number[];
  readonly verdict: Verdict;
};

function preferring(
  cards: readonly string[],
  fits: (card: string) => boolean
): readonly string[] {
  const fitting = cards.filter(fits);
  return fitting.length > 0 ? fitting : cards;
}

export function handOf(table: HeartsTable, seat = table.seat) {
  return present(table.hands[seat], 'every seat holds a hand');
}

export function playable(table: HeartsTable): readonly string[] {
  const { rules, trick, tricks, broken } = table;
  const hand = handOf(table);
  const [led] = trick;
  const careful = tricks === 0 && !rules.pointsFirst;
  const clean = careful ? preferring(hand, (card) => !isPoint(card)) : hand;
  if (led !== undefined) {
    const following = hand.filter((card) => suit(card) === suit(led));
    return following.length > 0 ? following : clean;
  }
  if (tricks === 0 && !rules.rotates)
    return hand.filter((card) => card === '2C');
  return broken ? clean : preferring(clean, (card) => suit(card) !== 'H');
}

function worth(card: string, spot: boolean): number {
  if (card === 'QS') return spot ? 25 : 13;
  if (suit(card) !== 'H') return 0;
  return spot ? rank(card) + 2 : 1;
}

type Taken = Pick<HeartsTable, 'rules' | 'taken'>;
export type Points = {
  readonly penalties: readonly number[];
  readonly withTheJack: readonly number[];
};

function penalties({ rules, taken }: Taken): readonly number[] {
  return taken.map((cards) =>
    cards.reduce((sum, card) => sum + worth(card, rules.spot), 0)
  );
}

function lessTheJack(
  { rules, taken }: Taken,
  points: readonly number[]
): readonly number[] {
  return points.map((own, seat) =>
    rules.jack && taken[seat]?.includes('JD') ? own - 10 : own
  );
}

export function pointsSoFar(table: Taken): Points {
  const taken = penalties(table);
  return { penalties: taken, withTheJack: lessTheJack(table, taken) };
}

function swung(
  table: HeartsTable,
  mode: 'add' | 'sub' | 'choice'
): readonly number[] | 'ask' {
  const { rules, won } = table;
  const points = penalties(table);
  const all = rules.spot ? 129 : 26;
  const sun = rules.sun ? won.indexOf(13) : -1;
  const shooter = sun >= 0 ? sun : points.indexOf(all);
  if (shooter < 0) return points;
  if (mode === 'choice') return 'ask';
  const swing = sun >= 0 ? all * 2 : all;
  return SEATS.map((_, seat) => {
    if (mode === 'sub') return seat === shooter ? -swing : 0;
    return seat === shooter ? 0 : swing;
  });
}

function openingSeat(
  rules: HouseRules,
  deal: number,
  hands: HeartsTable['hands']
): number {
  return rules.rotates
    ? (deal - 1) % 4
    : hands.findIndex((hand) => hand.includes('2C'));
}

export function dealt(
  table: Pick<HeartsTable, 'rules' | 'deal' | 'scores' | 'last'>,
  hands: HeartsTable['hands']
): HeartsTable {
  const { rules, deal } = table;
  const passing = rules.passes && TO_THE[(deal - 1) % 4] !== 0;
  return {
    ...table,
    phase: passing ? 'pass' : 'play',
    hands,
    seat: passing ? 0 : openingSeat(rules, deal, hands),
    trick: [],
    tricks: 0,
    broken: false,
    taken: SEATS.map(() => []),
    won: SEATS.map(() => 0),
    verdict: { winner: null, reason: null },
  };
}

function leaders(scores: readonly number[]): readonly string[] {
  const best = Math.min(...scores);
  return SEATS.filter((_, seat) => scores[seat] === best);
}

function decided(rules: HouseRules, scores: readonly number[]): boolean {
  if (rules.single) return true;
  if (!scores.some((score) => score >= rules.target)) return false;
  return !rules.tiesPlayOn || leaders(scores).length === 1;
}

function lowest(scores: readonly number[]): string {
  const winners = leaders(scores);
  if (winners.length === SEATS.length) return 'draw';
  return winners.length === 1
    ? present(winners[0], 'the lowest score belongs to a seat')
    : JSON.stringify(winners);
}

export function settled(
  table: HeartsTable,
  next: () => HeartsTable['hands'],
  mode = table.rules.moon
): HeartsTable {
  const { rules, taken } = table;
  const swing = swung(table, mode);
  if (swing === 'ask') {
    const shooter = Math.max(table.won.indexOf(13), 0);
    const seat = taken.findIndex(
      (cards) => cards.filter(isPoint).length === 14
    );
    return { ...table, phase: 'moon', seat: seat < 0 ? shooter : seat };
  }
  const last = lessTheJack(table, swing);
  const scores = last.map((points, seat) => points + (table.scores[seat] ?? 0));
  if (!decided(rules, scores))
    return dealt({ rules, deal: table.deal + 1, scores, last }, next());
  return {
    ...table,
    phase: 'done',
    scores,
    last,
    verdict: { winner: lowest(scores), reason: rules.reason },
  };
}

export function afterPassing(
  table: HeartsTable,
  passes: readonly (readonly string[])[]
): HeartsTable {
  const step = present(TO_THE[(table.deal - 1) % 4], 'a passing direction');
  const hands = table.hands.map((hand, seat) => [
    ...hand.filter((card) => !passes[seat]?.includes(card)),
    ...present(passes[(seat + 4 - step) % 4], 'every seat passes'),
  ]);
  return {
    ...table,
    phase: 'play',
    hands,
    seat: openingSeat(table.rules, table.deal, hands),
  };
}

export function afterCard(table: HeartsTable, card: string): HeartsTable {
  const { rules, seat, trick, hands } = table;
  const played = [...trick, card];
  const laid = {
    ...table,
    trick: played,
    hands: hands.map((hand, at) =>
      at === seat ? hand.filter((held) => held !== card) : hand
    ),
    broken:
      table.broken ||
      suit(card) === 'H' ||
      (rules.queenBreaks && card === 'QS'),
  };
  const leader = (seat + 4 - trick.length) % 4;
  if (played.length < 4) return { ...laid, seat: (seat + 1) % 4 };
  const led = suit(present(played[0], 'a trick has a first card'));
  const best = Math.max(...played.filter((own) => suit(own) === led).map(rank));
  const taker =
    (leader +
      played.findIndex((own) => suit(own) === led && rank(own) === best)) %
    4;
  return {
    ...laid,
    trick: [],
    tricks: table.tricks + 1,
    seat: taker,
    taken: table.taken.map((cards, at) =>
      at === taker ? [...cards, ...played] : cards
    ),
    won: table.won.map((count, at) => (at === taker ? count + 1 : count)),
  };
}

export function canClaim(table: HeartsTable): boolean {
  const { phase, trick, tricks, seat, hands } = table;
  const own = handOf(table);
  const others = hands.flatMap((hand, at) => (at === seat ? [] : hand));
  return (
    phase === 'play' &&
    trick.length === 0 &&
    tricks > 0 &&
    own.length > 1 &&
    own.every((card) =>
      others.every(
        (other) => suit(other) !== suit(card) || rank(other) < rank(card)
      )
    )
  );
}

export function afterClaim(table: HeartsTable): HeartsTable {
  const { seat, hands } = table;
  const left = handOf(table).length;
  return {
    ...table,
    hands: SEATS.map(() => []),
    tricks: table.tricks + left,
    taken: table.taken.map((cards, at) =>
      at === seat ? [...cards, ...hands.flat()] : cards
    ),
    won: table.won.map((count, at) => (at === seat ? count + left : count)),
  };
}
