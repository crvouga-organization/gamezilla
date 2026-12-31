import { present } from '@platform/assert-shared/present';
import {
  chosen,
  nextPick,
  pickBelow,
} from '@product/game-scenarios-harness/draws';
import type { HeartsPosition } from '@product/hearts-shared/hearts-position';
import { decodeHearts } from '@product/hearts-shared/hearts-position';
import { heartsHands } from '@product/hearts-shared/hearts-rules';
import { penaltyPointsTaken } from '@product/hearts-shared/hearts-tricks';
import { takenPoints } from '@product/hearts-shared/scoring';
import { cardsIn, DECK, isPoint, rank, suit } from './cards';
import type { HeartsTable, HouseRules, Points } from './hearts-table';
import {
  afterCard,
  afterClaim,
  afterPassing,
  canClaim,
  dealt,
  handOf,
  playable,
  pointsSoFar,
  SEATS,
  settled,
} from './hearts-table';
import type { Referee } from './referee';
import type { Result, Secret } from './secret-play';
import { apart, together } from './secret-play';

const STRONG = 'ACKCQCADKDASKSQSAHKHQHJHTH';
const ONLY_POINTS = 'QSAHKHQHJHTH9H8H7H6H5H4H3H';
const START = 'hearts:1:pass:0,0,0,0:-::-';
const LAST_DEAL_AFTER_A_MOON =
  'hearts:2:play:0,26,26,26:1::0,26,26,26:g30.mchoice.np.rot';

function amountIn(words: readonly string[], letter: string): number | null {
  const word = words.find((text) => new RegExp(`^${letter}\\d+$`).test(text));
  return word === undefined ? null : Number(word.slice(1));
}

function endOf(
  words: readonly string[]
): Pick<HouseRules, 'target' | 'reason'> {
  const target = amountIn(words, 'g');
  if (target !== null) return { target, reason: 'target score' };
  if (words.includes('quick')) return { target: 50, reason: 'quick score' };
  if (words.includes('spot')) return { target: 500, reason: 'spot score' };
  return {
    target: 100,
    reason: words.includes('single') ? 'single deal' : 'lowest score',
  };
}

function houseRules(position: string): HouseRules {
  const words = (position.split(':')[7] ?? '').split('.');
  const has = (word: string): boolean => words.includes(word);
  return {
    ...endOf(words),
    single: has('single'),
    spot: has('spot'),
    passes: !has('np'),
    passed: amountIn(words, 'p') ?? 3,
    rotates: has('rot'),
    jack: has('jd'),
    moon: has('msub') ? 'sub' : has('mchoice') ? 'choice' : 'add',
    sun: has('sun'),
    queenBreaks: has('qb') || has('open'),
    pointsFirst: has('t1') || has('open'),
    tiesPlayOn: [...words].sort().join(' ') === 'np rot',
  };
}

function handsIn(secret: Secret): readonly (readonly string[])[] {
  return typeof secret === 'string'
    ? secret.split('|').slice(1).map(cardsIn)
    : [];
}

function sorted(cards: readonly string[]): string {
  return [...cards].sort().join(' ');
}

function handsText(hands: readonly (readonly string[])[]): string {
  return hands.map(sorted).join(' / ');
}

function wholeDeck(hands: readonly (readonly string[])[]): boolean {
  return (
    hands.every((hand) => hand.length === 13) &&
    sorted(hands.flat()) === sorted(DECK)
  );
}

function arranged(secret: Secret, pick: number): Secret {
  const given = [STRONG, ONLY_POINTS][pick % 3];
  if (typeof secret !== 'string' || given === undefined) return secret;
  const special = cardsIn(given);
  const others = handsIn(secret)
    .flat()
    .filter((card) => !special.includes(card));
  const seat = 1 + (nextPick(pick) % 3);
  const hands = SEATS.map((_, at) => {
    const from = 13 * (at - (at > seat ? 1 : 0));
    return at === seat ? special : others.slice(from, from + 13);
  });
  if (!hands[0]?.includes('2C')) {
    const holder = hands.findIndex((hand) => hand.includes('2C'));
    [hands[0], hands[holder]] = [
      present(hands[holder], 'the hand with the two of clubs'),
      present(hands[0], 'the first hand'),
    ];
  }
  return [
    secret.split('|')[0],
    ...hands.map((hand) => DECK.filter((card) => hand.includes(card)).join('')),
  ].join('|');
}

function isPass(table: HeartsTable, seat: number, text: string): boolean {
  const cards = cardsIn(text);
  return (
    text.length === cards.length * 2 &&
    cards.length === table.rules.passed &&
    new Set(cards).size === cards.length &&
    cards.every((card) => handOf(table, seat).includes(card))
  );
}

function allows(table: HeartsTable, action: string): boolean {
  if (table.phase === 'pass') {
    const passes = apart(action);
    return SEATS.every((_, seat) => isPass(table, seat, passes[seat] ?? ''));
  }
  if (table.phase === 'moon')
    return action === 'moon:add' || action === 'moon:sub';
  if (table.phase === 'done') return false;
  return action === 'claim'
    ? canClaim(table)
    : playable(table).includes(action);
}

function play(
  table: HeartsTable,
  action: string,
  { secret }: Result
): HeartsTable {
  const nextHands = (): readonly (readonly string[])[] => {
    const hands = handsIn(secret);
    return wholeDeck(hands) ? hands : [['not a whole deck']];
  };
  if (table.phase === 'pass')
    return afterPassing(table, apart(action).map(cardsIn));
  if (table.phase === 'moon')
    return settled(table, nextHands, action === 'moon:add' ? 'add' : 'sub');
  const after =
    action === 'claim' ? afterClaim(table) : afterCard(table, action);
  return after.tricks === 13 ? settled(after, nextHands) : after;
}

function strongest(table: HeartsTable): number {
  const strength = table.hands.map(
    (hand, seat) =>
      100 * (table.taken[seat]?.filter(isPoint).length ?? 0) +
      hand.reduce((sum, card) => sum + rank(card), 0)
  );
  return strength.indexOf(Math.max(...strength));
}

function byRank(cards: readonly string[]): readonly string[] {
  return [...cards].sort((left, right) => rank(left) - rank(right));
}

function towardsTheMoon(table: HeartsTable, pick: number): string | null {
  const hunter = strongest(table);
  const { rules, phase, seat, trick } = table;
  if (phase === 'moon') return pick % 2 === 0 ? 'moon:add' : 'moon:sub';
  if (phase === 'pass')
    return together(
      table.hands.map((hand, at) =>
        (at === hunter
          ? byRank(hand).slice(0, rules.passed)
          : byRank(hand).slice(-rules.passed)
        ).join('')
      )
    );
  if (canClaim(table) && pick % 3 === 0) return 'claim';
  const cards = byRank(playable(table));
  if (seat === hunter) return cards.at(-1) ?? null;
  const [led = ''] = trick;
  const gifts = cards.filter(
    (card) => isPoint(card) && suit(card) !== suit(led)
  );
  return gifts.at(-1) ?? cards[0] ?? null;
}

function somePass(table: HeartsTable, pick: number): string {
  const wrong = nextPick(pick) % 5;
  return together(
    table.hands.map((hand, seat) => {
      const from = pickBelow(hand.length, nextPick(pick + seat));
      const cards = [...hand.slice(from), ...hand.slice(0, from)];
      const count = table.rules.passed + (seat === 1 && wrong === 0 ? 1 : 0);
      const own = cards.slice(0, count);
      if (seat === 2 && wrong === 1)
        return [...own.slice(1), chosen(DECK, pick)].join('');
      return own.join('');
    })
  );
}

function candidate(table: HeartsTable, pick: number): string {
  const next = nextPick(pick);
  if (table.phase === 'pass') return somePass(table, pick);
  if (table.phase === 'moon')
    return chosen(['moon:add', 'moon:sub', 'moon:both', 'claim'], pick);
  const hand = handOf(table);
  if (next % 10 === 0) return chosen(['claim', 'ZZ', '', '10H', 'pass'], pick);
  if (next % 10 < 4 || hand.length === 0) return chosen(DECK, pick);
  return chosen(hand, pick);
}

function tableText(
  table: Pick<HeartsTable, 'deal' | 'phase' | 'scores' | 'last' | 'trick'>,
  { penalties: taken, withTheJack }: Points,
  hands: readonly (readonly string[])[]
): string {
  const { deal, phase, scores, last, trick } = table;
  const soFar =
    phase === 'play' ? `${taken.join(',')} or ${withTheJack.join(',')}` : '-';
  return `deal ${String(deal)} ${phase} scores ${scores.join(',')} last ${last?.join(',') ?? 'none'} taken ${soFar} trick ${trick.join(' ')} hands ${handsText(hands)}`;
}

type PointsShown = {
  readonly [Kind in keyof Points]: (
    position: HeartsPosition
  ) => readonly number[];
};

export function tableShown({
  penalties: charged,
  withTheJack,
}: PointsShown): Referee<HeartsTable>['shown'] {
  return (position, secret) => {
    const table = present(
      decodeHearts(position) ?? undefined,
      'a Hearts position'
    );
    const { plays } = table;
    return tableText(
      { ...table, trick: plays.slice(plays.length - (plays.length % 4)) },
      { penalties: charged(table), withTheJack: withTheJack(table) },
      typeof secret === 'string'
        ? SEATS.map((side) => cardsIn(heartsHands.hand(secret, side)))
        : []
    );
  };
}

export const HEARTS_REFEREE: Referee<HeartsTable> = {
  longRun: 160,
  starts: [START, START, START, LAST_DEAL_AFTER_A_MOON],
  lateStarts: [
    'hearts:9:play:90,60,60,60:0::0,0,1,25:np.rot',
    'hearts:5:play:40,80,40,80:0::26,0,26,26:np.rot',
  ],
  options: [
    'single',
    'quick',
    'spot',
    'classic',
    'jd:on',
    'moon:sub',
    'moon:choice',
    'sun:on',
    'pass:none',
    'lead:rotate',
    'rules:qbreaks',
    'rules:t1points',
    'rules:open',
    'g5',
    'g30',
    'p1',
    'p2',
    'p4',
    'single',
    'g5',
  ],
  arranged,
  open: (position, secret) => {
    const [, deal, , scores = '', , , last = '-'] = position.split(':');
    return dealt(
      {
        rules: houseRules(position),
        deal: Number(deal),
        scores: scores.split(',').map(Number),
        last: last === '-' ? null : last.split(',').map(Number),
      },
      handsIn(secret)
    );
  },
  allows,
  legal: (table) => {
    if (table.phase === 'pass')
      return [present(towardsTheMoon(table, 1) ?? undefined, 'a pass')];
    if (table.phase === 'moon') return ['moon:add', 'moon:sub'];
    return table.phase === 'done' ? [] : playable(table);
  },
  offersSome: ({ phase }) => phase === 'pass',
  play,
  nearer: towardsTheMoon,
  candidate,
  turn: ({ seat }) => present(SEATS[seat], 'a seat of the table'),
  verdict: ({ verdict }) => verdict,
  board: (table) => tableText(table, pointsSoFar(table), table.hands),
  shown: tableShown({
    penalties: penaltyPointsTaken,
    withTheJack: takenPoints,
  }),
};
