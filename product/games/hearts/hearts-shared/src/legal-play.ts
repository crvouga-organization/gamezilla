import { present } from '@platform/assert-shared/present';
import { QUEEN_OF_SPADES } from './card-values';
import { type Card, DECK, rankOf, suitOf } from './hearts-cards';
import { type HeartsPosition, positionRules } from './hearts-position';
import { seatToPlay } from './hearts-tricks';
import type { Seat } from './seating';

export function heartsBroken(position: HeartsPosition): boolean {
  const breaking = positionRules(position).breaking;
  if (breaking === 'qbreaks' || breaking === 'open')
    return position.plays.some(
      (card) => suitOf(card) === 'H' || card === QUEEN_OF_SPADES
    );
  return position.plays.some((card) => suitOf(card) === 'H');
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
    const rules = positionRules(position);
    if (!rules.rotateLead) return 'lead the two of clubs';
    if (rules.breaking !== 't1points') return 'no points on the first trick';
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
