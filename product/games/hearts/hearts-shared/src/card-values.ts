import { present } from '@platform/assert-shared/present';
import { type Card, rankOf, type Suit, suitOf } from './hearts-cards';
import {
  type HeartsFormat,
  type HeartsRulesConfig,
  JACK_OF_DIAMONDS_BONUS,
} from './hearts-variants';

export const TWO_OF_CLUBS: Card = '2C';
export const QUEEN_OF_SPADES: Card = 'QS';
export const JACK_OF_DIAMONDS: Card = 'JD';
export const DEAL_POINTS = 26;

export function dealPoints(
  rulesOrFormat: HeartsFormat | HeartsRulesConfig = 'classic'
): number {
  const format =
    typeof rulesOrFormat === 'string' ? rulesOrFormat : rulesOrFormat.format;
  return format === 'spot' ? 129 : DEAL_POINTS;
}

export function cardPenaltyPoints(
  card: Card,
  rulesOrFormat: HeartsFormat | HeartsRulesConfig = 'classic'
): number {
  const format =
    typeof rulesOrFormat === 'string' ? rulesOrFormat : rulesOrFormat.format;
  if (format === 'spot')
    return card === QUEEN_OF_SPADES
      ? 25
      : suitOf(card) === 'H'
        ? rankOf(card) + 2
        : 0;
  if (card === QUEEN_OF_SPADES) return 13;
  return suitOf(card) === 'H' ? 1 : 0;
}

export function cardPoints(
  card: Card,
  rulesOrFormat: HeartsFormat | HeartsRulesConfig = 'classic'
): number {
  if (
    typeof rulesOrFormat !== 'string' &&
    rulesOrFormat.jackOfDiamonds &&
    card === JACK_OF_DIAMONDS
  )
    return JACK_OF_DIAMONDS_BONUS;
  return cardPenaltyPoints(card, rulesOrFormat);
}

const SUIT_SYMBOLS: Readonly<Record<Suit, string>> = {
  C: '♣',
  D: '♦',
  S: '♠',
  H: '♥',
};

export function cardLabel(card: Card): string {
  const rank = card[0] === 'T' ? '10' : present(card[0], 'card[0]');
  return `${rank}${SUIT_SYMBOLS[suitOf(card)]}`;
}
