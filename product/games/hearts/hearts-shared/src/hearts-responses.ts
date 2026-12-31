import { cardPoints } from './card-values';
import type { Card } from './hearts-cards';
import { type HeartsPosition, positionRules } from './hearts-position';
import { currentTrick, trickWinner } from './hearts-tricks';
import { legalCards } from './legal-play';
import { trickPoints } from './scoring';
import type { Seat } from './seating';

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
