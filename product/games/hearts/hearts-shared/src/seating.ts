import { present } from '@platform/assert-shared/present';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import type { HeartsRulesConfig } from './hearts-variants';

export const HEARTS_SIDES = ['white', 'black', 'red', 'blue'] as const;
export type HeartsSide = (typeof HEARTS_SIDES)[number];
export type Seat = 0 | 1 | 2 | 3;
export const SEATS: readonly Seat[] = [0, 1, 2, 3];

export function seatAt(index: number): Seat | undefined {
  return SEATS[index];
}

export function isHeartsSide(text: string): text is HeartsSide {
  return HEARTS_SIDES.some((side) => side === text);
}

export function sideOfSeat(seat: Seat): HeartsSide {
  return HEARTS_SIDES[seat];
}

export function seatOfSide(side: GameSide): Seat {
  return present(seatAt(HEARTS_SIDES.indexOf(side)), `the seat of ${side}`);
}

export function seatAfter(seat: Seat, steps: number): Seat {
  return present(
    seatAt((((seat + steps) % 4) + 4) % 4),
    'the seat after a seat'
  );
}

export type PassDirection = 'left' | 'right' | 'across' | 'hold';
const DIRECTIONS: readonly PassDirection[] = [
  'left',
  'right',
  'across',
  'hold',
];

export function passDirection(deal: number): PassDirection {
  return present(DIRECTIONS[(deal - 1) % 4], 'DIRECTIONS[(deal - 1) % 4]');
}

export function passTarget(
  seat: Seat,
  deal: number,
  rules?: HeartsRulesConfig
): Seat {
  const direction = rules?.passing === 'none' ? 'hold' : passDirection(deal);
  return seatAfter(
    seat,
    direction === 'left'
      ? 1
      : direction === 'right'
        ? 3
        : direction === 'across'
          ? 2
          : 0
  );
}
