import { present } from '@pkgs/assert-root-shared-ts/present';
import {
  type Card,
  cardPoints,
  DECK,
  dealPoints,
  QUEEN_OF_SPADES,
  rankOf,
  SUITS,
  suitOf,
  writeCards,
} from './hearts-cards';
import type { HeartsFormat, HeartsPosition, Seat } from './hearts-position';
import { seatAfter } from './hearts-position';
import {
  currentTrick,
  heartsBroken,
  legalCards,
  seatToPlay,
  type Trick,
  takenPoints,
  tricksOf,
  trickWinner,
} from './hearts-tricks';

type Suit = ReturnType<typeof suitOf>;
type Voids = Record<Suit, boolean[]>;

export type HardPlayReason =
  | 'pass'
  | 'lead'
  | 'follow'
  | 'discard'
  | 'moon-offense'
  | 'moon-defense'
  | 'qos-flush'
  | 'qos-dump'
  | 'forced-dump'
  | 'duck';

export type HardSuggestion = {
  readonly action: string;
  readonly reason: HardPlayReason;
  readonly moonOffense: boolean;
  readonly moonThreat: Seat | null;
};

type HardContext = {
  readonly position: HeartsPosition;
  readonly seat: Seat;
  readonly hand: readonly Card[];
  readonly played: ReadonlySet<Card>;
  readonly voids: Voids;
  readonly taken: readonly number[];
  readonly moonOffense: boolean;
  readonly moonThreat: Seat | null;
};

type PlayPick = { readonly card: Card; readonly reason: HardPlayReason };
type PassChoice = { readonly cards: readonly Card[]; readonly score: number };

function buildVoids(position: HeartsPosition): Voids {
  const voids: Voids = {
    C: [false, false, false, false],
    D: [false, false, false, false],
    H: [false, false, false, false],
    S: [false, false, false, false],
  };
  for (const trick of tricksOf(position)) {
    const first = trick.cards[0];
    if (first === undefined) continue;
    const led = suitOf(first);
    for (let i = 1; i < trick.cards.length; i += 1) {
      const card = present(trick.cards[i], 'trick card');
      if (suitOf(card) !== led) voids[led][seatAfter(trick.leader, i)] = true;
    }
  }
  return voids;
}

function unplayedInSuit(suit: Suit, ctx: HardContext): Card[] {
  return DECK.filter(
    (c) => suitOf(c) === suit && !ctx.played.has(c) && !ctx.hand.includes(c)
  );
}

function suitLoserCount(cards: readonly Card[], opp: readonly Card[]): number {
  if (cards.length === 0) return 0;
  const topOpp = opp.reduce((max, c) => Math.max(max, rankOf(c)), 0);
  const masters = cards.filter((c) => rankOf(c) > topOpp).length;
  return masters >= opp.length
    ? 0
    : Math.min(cards.length - masters, opp.length);
}

function detectMoonOffense(
  position: HeartsPosition,
  seat: Seat,
  hand: readonly Card[],
  taken: readonly number[]
): boolean {
  if (hand.length < 2 || taken.some((pts, s) => s !== seat && pts > 0)) {
    return false;
  }
  const played = new Set(position.plays);
  let losers = 0;
  let masters = 0;
  for (const suit of SUITS) {
    const mine = hand.filter((c) => suitOf(c) === suit);
    const opp = DECK.filter(
      (c) => suitOf(c) === suit && !played.has(c) && !hand.includes(c)
    );
    const topOpp = opp.reduce((max, c) => Math.max(max, rankOf(c)), 0);
    masters += mine.filter((c) => rankOf(c) > topOpp).length;
    losers += suitLoserCount(mine, opp);
  }
  const myTaken = taken[seat] ?? 0;
  if (myTaken > 0) {
    return (
      losers <= 1 || (myTaken >= dealPoints(position.format) / 2 && losers <= 2)
    );
  }
  return (
    losers <= 1 &&
    masters >= Math.ceil(hand.length * 0.6) &&
    hand.some((c) => suitOf(c) === 'H')
  );
}

function detectMoonThreat(
  position: HeartsPosition,
  seat: Seat,
  taken: readonly number[]
): Seat | null {
  const nonzero = ([0, 1, 2, 3] as const).filter((s) => (taken[s] ?? 0) > 0);
  const suspect = nonzero.length === 1 ? nonzero[0] : undefined;
  if (suspect === undefined || suspect === seat) return null;
  return (taken[suspect] ?? 0) >= (position.format === 'spot' ? 18 : 4)
    ? suspect
    : null;
}

function buildContext(
  position: HeartsPosition,
  seat: Seat,
  hand: readonly Card[]
): HardContext {
  const taken = takenPoints(position);
  return {
    position,
    seat,
    hand,
    played: new Set(position.plays),
    voids: buildVoids(position),
    taken,
    moonOffense: detectMoonOffense(position, seat, hand, taken),
    moonThreat: detectMoonThreat(position, seat, taken),
  };
}

function scoreSpadesKeep(cards: readonly Card[]): number {
  if (cards.length === 0) return 18;
  const lowCount = cards.filter((c) => rankOf(c) < 12).length;
  let total = lowCount * 2;
  if (cards.includes(QUEEN_OF_SPADES)) {
    total += lowCount >= 4 ? 4 : lowCount === 3 ? -45 : -120;
  }
  for (const high of ['AS', 'KS'] as const) {
    if (cards.includes(high))
      total += lowCount >= 4 ? 0 : lowCount === 3 ? -28 : -80;
  }
  return total;
}

function scoreHeartsKeep(cards: readonly Card[], format: HeartsFormat): number {
  if (cards.length === 0) return format === 'spot' ? 28 : 20;
  const lowCount = cards.filter((c) => rankOf(c) <= 6).length;
  return cards.reduce((sum, card) => {
    const rank = rankOf(card);
    if (format === 'spot') {
      const bare = rank >= 10 && lowCount < 2 ? 22 : 0;
      return sum + (rank <= 5 ? 3 : -rank * 3 - bare);
    }
    if (rank <= 6) return sum + 4;
    return sum + (rank <= 9 ? -rank * 1.5 : -(rank - 5) * 7 + lowCount * 3);
  }, 0);
}

function scoreMinorKeep(cards: readonly Card[], suit: 'C' | 'D'): number {
  if (cards.length === 0) return suit === 'D' ? 50 : 42;
  if (cards.length === 1 && cards[0] !== undefined) {
    return rankOf(cards[0]) <= 8 ? 14 : -22;
  }
  const lowCount = cards.filter((c) => rankOf(c) <= 7).length;
  let total = cards.length === 2 ? 4 : 0;
  for (const card of cards) {
    if (rankOf(card) >= 10)
      total -= Math.max(0, (rankOf(card) - 8) * 6 - lowCount * 4);
  }
  return total;
}

function keepScore(kept: readonly Card[], format: HeartsFormat): number {
  return (
    scoreMinorKeep(
      kept.filter((c) => suitOf(c) === 'C'),
      'C'
    ) +
    scoreMinorKeep(
      kept.filter((c) => suitOf(c) === 'D'),
      'D'
    ) +
    scoreHeartsKeep(
      kept.filter((c) => suitOf(c) === 'H'),
      format
    ) +
    scoreSpadesKeep(kept.filter((c) => suitOf(c) === 'S'))
  );
}

function bestThird(
  hand: readonly Card[],
  first: number,
  second: number,
  format: HeartsFormat
): PassChoice {
  let best: PassChoice = { cards: [], score: Number.NEGATIVE_INFINITY };
  for (let third = second + 1; third < hand.length; third += 1) {
    const kept = hand.filter(
      (_, i) => i !== first && i !== second && i !== third
    );
    const score = keepScore(kept, format);
    if (score > best.score) {
      best = {
        cards: [
          present(hand[first], 'hand[first]'),
          present(hand[second], 'hand[second]'),
          present(hand[third], 'hand[third]'),
        ],
        score,
      };
    }
  }
  return best;
}

function chooseHardPass(hand: readonly Card[], format: HeartsFormat): string {
  if (hand.length <= 3) return writeCards(hand);
  let best: PassChoice = { cards: [], score: Number.NEGATIVE_INFINITY };
  for (let first = 0; first < hand.length - 2; first += 1) {
    for (let second = first + 1; second < hand.length - 1; second += 1) {
      const candidate = bestThird(hand, first, second, format);
      if (candidate.score > best.score) best = candidate;
    }
  }
  return writeCards(best.cards);
}

function isMaster(card: Card, ctx: HardContext): boolean {
  return unplayedInSuit(suitOf(card), ctx).every(
    (o) => rankOf(o) < rankOf(card)
  );
}

function isQsFlushLead(
  card: Card,
  higherOpp: number,
  ctx: HardContext
): boolean {
  if (suitOf(card) !== 'S' || ctx.played.has(QUEEN_OF_SPADES)) return false;
  const holdsHeavy =
    ctx.hand.includes(QUEEN_OF_SPADES) ||
    ctx.hand.includes('AS') ||
    ctx.hand.includes('KS');
  return !holdsHeavy && rankOf(card) < 12 && higherOpp >= 2;
}

function leadCardScore(card: Card, ctx: HardContext): number {
  const suit = suitOf(card);
  const rank = rankOf(card);
  const opp = unplayedInSuit(suit, ctx);
  const lowerOpp = opp.filter((c) => rankOf(c) < rank).length;
  const higherOpp = opp.length - lowerOpp;
  const qsOut = !ctx.played.has(QUEEN_OF_SPADES);
  const voids = ([0, 1, 2, 3] as const).filter(
    (s) => s !== ctx.seat && ctx.voids[suit][s]
  ).length;
  const flush = isQsFlushLead(card, higherOpp, ctx) ? 55 : 0;
  const voidRisk = voids * (qsOut ? 45 : 22);
  let ptRisk = card === QUEEN_OF_SPADES ? 140 : 0;
  if (suit === 'H') {
    ptRisk =
      (higherOpp >= 2 ? 12 : 42) +
      rank * (ctx.position.format === 'spot' ? 3 : 2);
  }
  return flush + higherOpp * 12 - lowerOpp * 9 - voidRisk - ptRisk - rank;
}

function chooseLead(legal: readonly Card[], ctx: HardContext): PlayPick {
  if (ctx.moonOffense) {
    const masters = legal.filter((c) => isMaster(c, ctx));
    const sorted = [...(masters.length > 0 ? masters : legal)].sort(
      (a, b) => rankOf(b) - rankOf(a)
    );
    return { card: present(sorted[0], 'sorted[0]'), reason: 'moon-offense' };
  }
  const ranked = legal
    .map((card) => ({ card, score: leadCardScore(card, ctx) }))
    .sort((a, b) => b.score - a.score);
  const card = present(ranked[0]?.card, 'lead choice');
  const higherOpp = unplayedInSuit(suitOf(card), ctx).filter(
    (c) => rankOf(c) > rankOf(card)
  ).length;
  return {
    card,
    reason: isQsFlushLead(card, higherOpp, ctx) ? 'qos-flush' : 'lead',
  };
}

function winningCardOf(trick: Trick): Card {
  const offset = (trickWinner(trick) - trick.leader + 4) % 4;
  return present(trick.cards[offset], 'winning card');
}

function defendMoonFollow(
  byRank: readonly Card[],
  winning: Card,
  trick: Trick,
  ctx: HardContext
): PlayPick | null {
  if (ctx.moonThreat === null || trickWinner(trick) !== ctx.moonThreat)
    return null;
  const over = byRank.filter(
    (c) => rankOf(c) > rankOf(winning) && c !== QUEEN_OF_SPADES
  );
  if (over.length === 0) return null;
  const hasPts = trick.cards.some(
    (c) => cardPoints(c, ctx.position.format) > 0
  );
  if (hasPts)
    return { card: present(over[0], 'stop moon'), reason: 'moon-defense' };
  if (
    trick.cards.length === 3 &&
    ctx.hand.some((c) => suitOf(c) === 'H') &&
    heartsBroken(ctx.position)
  ) {
    return { card: present(over.at(-1), 'break moon'), reason: 'moon-defense' };
  }
  return null;
}

function moonFollow(
  byRank: readonly Card[],
  winning: Card,
  ctx: HardContext
): PlayPick {
  const over = byRank.filter((c) => rankOf(c) > rankOf(winning));
  const masters = over.filter((c) => isMaster(c, ctx));
  const pool = masters.length > 0 ? masters : over;
  const pick = over.length > 0 ? pool.at(-1) : byRank[0];
  return { card: present(pick, 'moon follow'), reason: 'moon-offense' };
}

function forcedFollow(
  byRank: readonly Card[],
  trick: Trick,
  format: HeartsFormat
): PlayPick {
  const clean = byRank.filter((c) => cardPoints(c, format) === 0);
  if (trick.cards.length === 3) {
    if (clean.length > 0) {
      return { card: present(clean.at(-1), 'clean'), reason: 'forced-dump' };
    }
    const heart = format === 'spot' ? byRank[0] : byRank.at(-1);
    return { card: present(heart, 'heart'), reason: 'forced-dump' };
  }
  const mid = clean.length > 0 ? clean[0] : byRank[0];
  return { card: present(mid, 'follow'), reason: 'follow' };
}

function chooseFollow(
  legal: readonly Card[],
  trick: Trick,
  ctx: HardContext
): PlayPick {
  const byRank = [...legal].sort((a, b) => rankOf(a) - rankOf(b));
  const winning = winningCardOf(trick);
  if (ctx.moonOffense) return moonFollow(byRank, winning, ctx);
  if (
    legal.includes(QUEEN_OF_SPADES) &&
    rankOf(winning) > 12 &&
    trickWinner(trick) !== ctx.moonThreat
  ) {
    return { card: QUEEN_OF_SPADES, reason: 'qos-dump' };
  }
  const stop = defendMoonFollow(byRank, winning, trick, ctx);
  if (stop !== null) return stop;
  const format = ctx.position.format ?? 'classic';
  const hasPts = trick.cards.some((c) => cardPoints(c, format) > 0);
  if (ctx.position.plays.length < 4 && !hasPts) {
    return {
      card: present(byRank.at(-1), 'trick 1 honor'),
      reason: 'forced-dump',
    };
  }
  const under = byRank.filter((c) => rankOf(c) < rankOf(winning));
  if (under.length > 0) {
    return { card: present(under.at(-1), 'duck'), reason: 'duck' };
  }
  return forcedFollow(byRank, trick, format);
}

function discardPointValue(
  pts: number,
  rank: number,
  ctx: HardContext
): number {
  if (pts === 0) return 0;
  const base = ctx.position.format === 'spot' ? pts * 16 : 90 + rank * 4;
  return base + (ctx.moonThreat !== null ? 140 : 0);
}

function discardSuitBonus(
  card: Card,
  qsOut: boolean,
  hand: readonly Card[]
): number {
  const suit = suitOf(card);
  const rank = rankOf(card);
  const inSuit = hand.filter((c) => suitOf(c) === suit).length;
  if (suit === 'S') {
    if (rank > 12 && qsOut) return 220 + rank;
    return rank < 12 && qsOut && inSuit <= 4 ? -18 + rank * 3 : rank * 3;
  }
  const minorVoid = inSuit <= 2 ? (3 - inSuit) * 18 : 0;
  return minorVoid + rank * 3;
}

function discardCardScore(card: Card, winner: Seat, ctx: HardContext): number {
  const pts = cardPoints(card, ctx.position.format);
  if (winner === ctx.moonThreat && pts > 0) {
    return -1000 - pts * 20 - rankOf(card);
  }
  if (card === QUEEN_OF_SPADES) return 500;
  if (ctx.moonOffense) {
    return (isMaster(card, ctx) ? -300 : 0) - rankOf(card) - pts * 20;
  }
  const qsOut = !ctx.played.has(QUEEN_OF_SPADES);
  return (
    discardPointValue(pts, rankOf(card), ctx) +
    discardSuitBonus(card, qsOut, ctx.hand)
  );
}

function chooseDiscard(
  legal: readonly Card[],
  trick: Trick,
  ctx: HardContext
): PlayPick {
  const winner = trickWinner(trick);
  const ranked = legal
    .map((card) => ({ card, score: discardCardScore(card, winner, ctx) }))
    .sort((a, b) => b.score - a.score);
  const card = present(ranked[0]?.card, 'discard choice');
  let reason: HardPlayReason = 'discard';
  if (ctx.moonOffense) reason = 'moon-offense';
  else if (card === QUEEN_OF_SPADES) reason = 'qos-dump';
  else if (ctx.moonThreat !== null && winner !== ctx.moonThreat)
    reason = 'moon-defense';
  return { card, reason };
}

export function suggestHardMove(
  position: HeartsPosition,
  held: readonly Card[]
): HardSuggestion | null {
  if (position.phase === 'pass') {
    const action = chooseHardPass(held, position.format ?? 'classic');
    return { action, reason: 'pass', moonOffense: false, moonThreat: null };
  }
  const seat = seatToPlay(position);
  const legal = seat === null ? [] : legalCards(position, seat, held);
  if (seat === null || legal.length === 0) return null;
  const ctx = buildContext(position, seat, held);
  const trick = currentTrick(position);
  const pick =
    trick === undefined || trick.cards.length === 4
      ? chooseLead(legal, ctx)
      : legal.every((c) => suitOf(c) === suitOf(present(trick.cards[0], 'led')))
        ? chooseFollow(legal, trick, ctx)
        : chooseDiscard(legal, trick, ctx);
  return {
    action: pick.card,
    reason: pick.reason,
    moonOffense: ctx.moonOffense,
    moonThreat: ctx.moonThreat,
  };
}

export function chooseHardMove(
  position: HeartsPosition,
  held: readonly Card[],
  random: () => number
): string | null {
  void random;
  return suggestHardMove(position, held)?.action ?? null;
}
