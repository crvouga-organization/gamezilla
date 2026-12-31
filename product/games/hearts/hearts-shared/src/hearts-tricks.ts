import { present } from '@platform/assert-shared/present';
import { cardPenaltyPoints, dealPoints } from './card-values';
import { type Card, rankOf, suitOf } from './hearts-cards';
import { type HeartsPosition, positionRules } from './hearts-position';
import { type Seat, seatAfter, seatAt } from './seating';

export type Trick = {
  readonly leader: Seat;
  readonly cards: readonly Card[];
};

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

function tricksWonBySeat(position: HeartsPosition): number[] {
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
