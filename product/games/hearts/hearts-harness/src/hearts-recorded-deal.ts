import { DECK, parseCards } from '@product/hearts-shared/hearts-cards';

export function cardsInDeal(tricks: string): readonly string[] {
  const cards = parseCards(tricks.replaceAll(' ', ''));
  if (cards === null || cards.length !== DECK.length) {
    throw new Error(
      'A recorded Hearts deal must contain every card exactly once'
    );
  }
  return cards;
}
