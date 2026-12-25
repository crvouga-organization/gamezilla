import { assert } from '@pkgs/assert-root-shared-ts/singleton';

const MOST_PLACES = 1_000;

export function numbersBelow(count: number): readonly number[] {
  assert.inRange(count, 0, MOST_PLACES, 'a board has a limited size');
  return Array.from({ length: count }, (_, at) => at);
}

export function columnOf(cell: number, columns: number): number {
  assert.positive(columns, 'a board has columns');
  return cell % columns;
}

export function rowOf(cell: number, columns: number): number {
  assert.positive(columns, 'a board has columns');
  return Math.floor(cell / columns);
}

export function seatAfter(seat: number, seats: number): number {
  assert.positive(seats, 'a table has seats');
  return (seat + 1) % seats;
}
