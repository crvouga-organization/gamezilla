import { present } from '@pkgs/assert-root-shared-ts/present';
import {
  type Card,
  cardPenaltyPoints,
  cardPoints,
  DECK,
  dealPoints,
  JACK_OF_DIAMONDS,
  QUEEN_OF_SPADES,
  rankOf,
  suitOf,
} from './hearts-cards';
import { scoreLimit } from './hearts-limits';
import {
  type HeartsFormat,
  type HeartsPosition,
  type HeartsRulesConfig,
  positionRules,
  type Seat,
  seatAfter,
  seatAt,
  targetScore,
} from './hearts-position';
import { JACK_OF_DIAMONDS_BONUS } from './hearts-variants';

export type Trick = {
  readonly leader: Seat;
  readonly cards: readonly Card[];
};

export type MoonChoice = 'add' | 'sub';

export type MoonShot = {
  readonly kind: 'moon' | 'sun';
  readonly shooter: Seat;
};

function bestOf(cards: readonly Card[], start: number, end: number): number {
  const led = suitOf(present(cards[start], 'the card that leads a trick'));
  let best = start;
  let bestRank = -1;
  for (let at = start; at < end; at += 1) {
    const card = present(cards[at], 'a card of the trick');
    if (suitOf(card) === led && rankOf(card) > bestRank) {
      best = at;
      bestRank = rankOf(card);
    }
  }
  return best - start;
}

export function trickWinner(trick: Trick): Seat {
  return seatAfter(trick.leader, bestOf(trick.cards, 0, trick.cards.length));
}

function leaderAfter(plays: readonly Card[], lead: Seat, upTo: number): Seat {
  let leader = lead;
  for (let at = 0; at <= upTo - 4; at += 4)
    leader = seatAfter(leader, bestOf(plays, at, at + 4));
  return leader;
}

export function tricksOf(position: HeartsPosition): readonly Trick[] {
  if (position.lead === null) return [];
  const tricks: Trick[] = [];
  let leader: Seat = position.lead;
  for (let at = 0; at < position.plays.length; at += 4) {
    const trick = { leader, cards: position.plays.slice(at, at + 4) };
    tricks.push(trick);
    if (trick.cards.length === 4) leader = trickWinner(trick);
  }
  return tricks;
}

export function currentTrick(position: HeartsPosition): Trick | undefined {
  if (position.lead === null || position.plays.length === 0) return undefined;
  const start = Math.floor((position.plays.length - 1) / 4) * 4;
  return {
    leader: leaderAfter(position.plays, position.lead, start),
    cards: position.plays.slice(start, start + 4),
  };
}

export function seatsOfPlays(position: HeartsPosition): readonly Seat[] {
  return tricksOf(position).flatMap((trick) =>
    trick.cards.map((_, index) => seatAfter(trick.leader, index))
  );
}

export function playedBy(position: HeartsPosition, seat: Seat): Card[] {
  const seats = seatsOfPlays(position);
  return position.plays.filter((_, index) => seats[index] === seat);
}

export function tricksWonBySeat(position: HeartsPosition): number[] {
  const won = [0, 0, 0, 0];
  for (const trick of tricksOf(position))
    if (trick.cards.length === 4) {
      const winner = trickWinner(trick);
      won[winner] = present(won[winner], 'won[winner]') + 1;
    }
  return won;
}

export function penaltyPointsTaken(position: HeartsPosition): number[] {
  const rules = positionRules(position);
  const taken = [0, 0, 0, 0];
  for (const trick of tricksOf(position))
    if (trick.cards.length === 4) {
      const winner = trickWinner(trick);
      const points = trick.cards.reduce(
        (sum, card) => sum + cardPenaltyPoints(card, rules),
        0
      );
      taken[winner] = present(taken[winner], 'taken[winner]') + points;
    }
  return taken;
}

export function jackOfDiamondsWinner(position: HeartsPosition): Seat | null {
  if (!positionRules(position).jackOfDiamonds) return null;
  for (const trick of tricksOf(position))
    if (trick.cards.length === 4 && trick.cards.includes(JACK_OF_DIAMONDS))
      return trickWinner(trick);
  return null;
}

function seatIndex(values: readonly number[], target: number): Seat | null {
  return seatAt(values.indexOf(target)) ?? null;
}

export function moonShot(position: HeartsPosition): MoonShot | null {
  if (position.plays.length !== 52) return null;
  const rules = positionRules(position);
  if (rules.shootTheSun) {
    const sunSeat = seatIndex(tricksWonBySeat(position), 13);
    if (sunSeat !== null) return { kind: 'sun', shooter: sunSeat };
  }
  const shooter = seatIndex(penaltyPointsTaken(position), dealPoints(rules));
  return shooter === null ? null : { kind: 'moon', shooter };
}

const SEATS_TO_PLAY = new WeakMap<HeartsPosition, Seat | null>();

function findSeatToPlay(position: HeartsPosition): Seat | null {
  if (position.phase === 'moon') return moonShot(position)?.shooter ?? null;
  if (position.phase !== 'play' || position.lead === null) return null;
  const inTrick = position.plays.length % 4;
  const leader = leaderAfter(
    position.plays,
    position.lead,
    position.plays.length - inTrick
  );
  return seatAfter(leader, inTrick);
}

export function seatToPlay(position: HeartsPosition): Seat | null {
  const known = SEATS_TO_PLAY.get(position);
  if (known !== undefined) return known;
  const seat = findSeatToPlay(position);
  SEATS_TO_PLAY.set(position, seat);
  return seat;
}

export function heartsBroken(position: HeartsPosition): boolean {
  const breaking = positionRules(position).breaking;
  if (breaking === 'qbreaks' || breaking === 'open')
    return position.plays.some(
      (card) => suitOf(card) === 'H' || card === QUEEN_OF_SPADES
    );
  return position.plays.some((card) => suitOf(card) === 'H');
}

export function trickPoints(
  cards: readonly Card[],
  rulesOrFormat?: HeartsFormat | HeartsRulesConfig
): number {
  return cards.reduce((sum, card) => sum + cardPoints(card, rulesOrFormat), 0);
}

export function takenPoints(position: HeartsPosition): number[] {
  const rules = positionRules(position);
  const taken = [0, 0, 0, 0];
  for (const trick of tricksOf(position))
    if (trick.cards.length === 4) {
      const winner = trickWinner(trick);
      const points = trickPoints(trick.cards, rules);
      taken[winner] = present(taken[winner], 'taken[winner]') + points;
    }
  return taken;
}

export function dealScores(
  taken: readonly number[],
  format?: HeartsFormat
): number[] {
  const total = dealPoints(format);
  const shooter = taken.indexOf(total);
  return shooter < 0
    ? [...taken]
    : taken.map((_, seat) => (seat === shooter ? 0 : total));
}

export function computeDealScores(
  position: HeartsPosition,
  choice?: MoonChoice
): number[] {
  const rules = positionRules(position);
  const shot = moonShot(position);
  const total = dealPoints(rules);
  let scores: number[];
  if (shot === null) {
    scores = penaltyPointsTaken(position);
  } else {
    const swing = shot.kind === 'sun' ? total * 2 : total;
    const mode: MoonChoice = choice ?? (rules.moon === 'sub' ? 'sub' : 'add');
    scores = [0, 1, 2, 3].map((seat) => {
      if (mode === 'sub') return seat === shot.shooter ? -swing : 0;
      return seat === shot.shooter ? 0 : swing;
    });
  }
  const jdWinner = jackOfDiamondsWinner(position);
  if (jdWinner !== null)
    scores[jdWinner] =
      present(scores[jdWinner], 'scores[jdWinner]') + JACK_OF_DIAMONDS_BONUS;
  return scores;
}

export function matchOver(
  scores: readonly number[],
  rulesOrFormat?: HeartsFormat | HeartsRulesConfig
): boolean {
  const format =
    typeof rulesOrFormat === 'string'
      ? rulesOrFormat
      : (rulesOrFormat?.format ?? 'classic');
  const limit =
    typeof rulesOrFormat === 'object'
      ? scoreLimit(rulesOrFormat)
      : targetScore(format);
  return format === 'single' || scores.some((score) => score >= limit);
}

export function lowestSeats(scores: readonly number[]): readonly Seat[] {
  const lowest = Math.min(...scores);
  return ([0, 1, 2, 3] as const).filter((seat) => scores[seat] === lowest);
}

function legalLeadCards(
  position: HeartsPosition,
  hand: readonly Card[]
): Card[] {
  if (position.plays.length < 4) {
    const rules = positionRules(position);
    if (!rules.rotateLead) return hand.filter((card) => card === '2C');
    const clean = hand.filter(
      (card) => suitOf(card) !== 'H' && card !== QUEEN_OF_SPADES
    );
    if (
      clean.length &&
      rules.breaking !== 'open' &&
      rules.breaking !== 't1points'
    )
      return clean;
  }
  const leads = heartsBroken(position)
    ? [...hand]
    : hand.filter((card) => suitOf(card) !== 'H');
  return leads.length > 0 ? leads : [...hand];
}

export function legalCards(
  position: HeartsPosition,
  seat: Seat,
  hand: readonly Card[]
): Card[] {
  if (position.phase !== 'play' || seatToPlay(position) !== seat) return [];
  const inTrick = position.plays.length % 4;
  if (inTrick === 0) return legalLeadCards(position, hand);
  const led = suitOf(
    present(
      position.plays[position.plays.length - inTrick],
      'position.plays[position.plays.length - inTrick]'
    )
  );
  const following = hand.filter((card) => suitOf(card) === led);
  if (following.length > 0) return following;
  const breaking = positionRules(position).breaking;
  const allowFirstTrickPoints = breaking === 't1points' || breaking === 'open';
  if (position.plays.length >= 4 || allowFirstTrickPoints) return [...hand];
  const safe = hand.filter(
    (card) => suitOf(card) !== 'H' && card !== QUEEN_OF_SPADES
  );
  return safe.length > 0 ? safe : [...hand];
}

export type CardRefusal =
  | 'not your turn'
  | 'not your card'
  | 'lead the two of clubs'
  | 'follow suit'
  | 'no points on the first trick'
  | 'hearts not broken';

export function cardRefusal(
  position: HeartsPosition,
  seat: Seat,
  hand: readonly Card[],
  card: Card
): CardRefusal | null {
  if (position.phase !== 'play' || seatToPlay(position) !== seat)
    return 'not your turn';
  if (!hand.includes(card)) return 'not your card';
  if (legalCards(position, seat, hand).includes(card)) return null;
  const inTrick = position.plays.length % 4;
  if (position.plays.length === 0) {
    if (!positionRules(position).rotateLead) return 'lead the two of clubs';
    if (card === QUEEN_OF_SPADES) return 'no points on the first trick';
  }
  if (inTrick === 0) return 'hearts not broken';
  const led = suitOf(
    present(
      position.plays[position.plays.length - inTrick],
      'position.plays[position.plays.length - inTrick]'
    )
  );
  return hand.some((held) => suitOf(held) === led)
    ? 'follow suit'
    : 'no points on the first trick';
}

export function canClaimRemainingTricks(
  position: HeartsPosition,
  seat: Seat,
  hand: readonly Card[]
): boolean {
  if (
    position.phase !== 'play' ||
    seatToPlay(position) !== seat ||
    position.plays.length < 4 ||
    position.plays.length % 4 !== 0 ||
    hand.length < 2
  )
    return false;
  const played = new Set(position.plays);
  const held = new Set(hand);
  const suits = new Set(hand.map(suitOf));
  for (const suit of suits) {
    const othersInSuit = DECK.filter(
      (card) => suitOf(card) === suit && !played.has(card) && !held.has(card)
    );
    if (othersInSuit.length === 0) continue;
    const highestOther = Math.max(...othersInSuit.map(rankOf));
    const lowestMine = Math.min(
      ...hand.filter((card) => suitOf(card) === suit).map(rankOf)
    );
    if (lowestMine <= highestOther) return false;
  }
  return true;
}
