import type { GameSide } from '@platform/turn-game-shared/game-rules';
import { type Card, writeCards } from '@product/hearts-shared/hearts-cards';
import { twoOfClubsSeat } from '@product/hearts-shared/hearts-hidden';
import type { HeartsPosition } from '@product/hearts-shared/hearts-position';
import { seatToPlay } from '@product/hearts-shared/hearts-tricks';
import { legalCards } from '@product/hearts-shared/legal-play';
import { sideOfSeat } from '@product/hearts-shared/seating';
import { journeyDeal } from './hearts-pass-journey.example';

export const DEAL = journeyDeal;
export const LEADER = twoOfClubsSeat(DEAL);

export function heldBy(
  hands: readonly (readonly Card[])[],
  seat: number
): readonly Card[] {
  return hands[seat] ?? [];
}

export function playing(count: number): {
  readonly position: HeartsPosition;
  readonly hands: readonly (readonly Card[])[];
} {
  let position: HeartsPosition = {
    deal: 4,
    phase: 'play',
    scores: [12, 30, 8, 28],
    lead: LEADER,
    plays: [],
    last: [0, 13, 0, 13],
  };
  const hands = DEAL.hands.map((hand) => [...hand]);
  for (let n = 0; n < count; n++) {
    const seat = seatToPlay(position);
    const card =
      seat === null
        ? undefined
        : legalCards(position, seat, heldBy(hands, seat))[0];
    if (seat === null || card === undefined) throw new Error('No card to play');
    hands[seat] = heldBy(hands, seat).filter((held) => held !== card);
    position = { ...position, plays: [...position.plays, card] };
  }
  return { position, hands };
}

export function seatToMove(table: ReturnType<typeof playing>): {
  readonly side: GameSide;
  readonly hand: string;
} {
  const seat = seatToPlay(table.position);
  if (seat === null) throw new Error('Nobody is to play');
  return {
    side: sideOfSeat(seat),
    hand: writeCards(heldBy(table.hands, seat)),
  };
}
