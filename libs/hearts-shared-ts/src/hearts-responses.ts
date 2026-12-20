import { type Card, cardPoints } from './hearts-cards';
import {
  type HeartsPosition,
  positionRules,
  type Seat,
} from './hearts-position';
import {
  currentTrick,
  legalCards,
  trickPoints,
  trickWinner,
} from './hearts-tricks';

export function trickResponses(
  position: HeartsPosition,
  seat: Seat,
  hand: readonly Card[]
) {
  const trick = currentTrick(position);
  if (!trick || trick.cards.length === 4) return [];
  const rules = positionRules(position);
  return legalCards(position, seat, hand).map((card) => {
    const cards = [...trick.cards, card];
    const winner = trickWinner({ leader: trick.leader, cards });
    return {
      card,
      winner,
      penalty: cardPoints(card, rules),
      ahead: winner === seat,
      points: trickPoints(cards, rules),
      complete: cards.length === 4,
    };
  });
}
