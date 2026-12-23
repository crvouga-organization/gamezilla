const RANKS = '23456789TJQKA';

export const DECK = [...'CDSH'].flatMap((of) =>
  [...RANKS].map((name) => `${name}${of}`)
);

export function cardsIn(text: string): readonly string[] {
  return text.match(/../g) ?? [];
}

export function rank(card: string): number {
  return RANKS.indexOf(card.charAt(0));
}

export function suit(card: string): string {
  return card.charAt(1);
}

export function isPoint(card: string): boolean {
  return suit(card) === 'H' || card === 'QS';
}
