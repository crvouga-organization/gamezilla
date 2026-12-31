import { type Card, DECK, isCard } from '@product/hearts-shared/hearts-cards';
import {
  decodeHearts,
  type HeartsPosition,
  positionRules,
} from '@product/hearts-shared/hearts-position';
import { seatToPlay } from '@product/hearts-shared/hearts-tricks';
import { legalCards } from '@product/hearts-shared/legal-play';
import {
  computeDealScores,
  lowestSeats,
} from '@product/hearts-shared/scoring';
import type { Seat } from '@product/hearts-shared/seating';

export function atFirstLead(encoded: string) {
  const table = decodeHearts(encoded);
  return (
    table?.phase === 'play' &&
    table.plays.length === 0 &&
    positionRules(table).format === 'single'
  );
}
export function playedCards(encoded: string) {
  return decodeHearts(encoded)?.plays.length;
}
export function finalScores(encoded: string) {
  const result = decodeHearts(encoded);
  return result?.phase === 'done' ? result.scores : undefined;
}
function readHand(cards: string[]) {
  const hand = cards.filter(isCard);
  if (hand.length !== 13) throw Error('Expected a full hand on each screen');
  return hand;
}
function shuffledIndex(seed: number) {
  let n = seed;
  return (size: number) => {
    n = (Math.imul(n, 1664525) + 1013904223) >>> 0;
    return Math.floor((n / 4294967296) * size);
  };
}
type Play = { seat: Seat; card: Card };
function playDeal(
  start: HeartsPosition,
  initial: readonly Card[][],
  pick: (size: number) => number
) {
  const hands = initial.map((hand) => hand.slice());
  let table = start;
  const line: Play[] = [];
  for (let index = 0; index < DECK.length; index++) {
    const seat = seatToPlay(table);
    if (seat === null) throw Error('Expected another Hearts trick');
    const hand = hands[seat];
    if (!hand) throw Error('No player at the next seat');
    const legal = legalCards(table, seat, hand);
    const card = legal[pick(legal.length)];
    if (!card) throw Error('The dealt hand has no legal play');
    hand.splice(hand.indexOf(card), 1);
    line.push({ seat, card });
    table = { ...table, plays: [...table.plays, card] };
  }
  const scores = computeDealScores(table);
  return { line, scores, winners: lowestSeats(scores) };
}

export function sharedLine(encoded: string, hands: string[][]) {
  const start = decodeHearts(encoded);
  if (!start || !atFirstLead(encoded))
    throw Error('Expected the opening lead of a one-deal game');
  if (hands.length !== 4) throw Error('Exactly four hands are required');
  const deal = hands.map(readHand);
  if (new Set(deal.flat()).size !== DECK.length)
    throw Error('The four players do not hold one deck');
  return chooseLine(start, deal);
}
function chooseLine(start: HeartsPosition, deal: Card[][]) {
  const pick = shuffledIndex(8321);
  let best: ReturnType<typeof playDeal> | undefined;
  for (let attempt = 0; attempt < 2500; attempt++) {
    const candidate = playDeal(start, deal, pick);
    if (candidate.winners.length !== 2) continue;
    best ??= candidate;
    if (candidate.winners.join() === '0,2') {
      best = candidate;
      if (candidate.line.at(-1)?.seat === 3 || attempt >= 120) break;
    }
    if (attempt >= 300) break;
  }
  if (!best)
    throw Error('No shared victory found among legal lines for this deal');
  return best;
}
