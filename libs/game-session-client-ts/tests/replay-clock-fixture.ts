import { expect } from 'bun:test';
import type { GameReplayPlayer } from '@libs/game-session-client-ts/game-replay-screen-view';
import { screen, within } from '@solidjs/testing-library';

function player(name: string): GameReplayPlayer {
  return {
    plainName: name,
    person: name,
    local: false,
    bot: false,
    sideLabel: name,
    you: false,
    winner: false,
  };
}

const alice = { ...player('Alice'), you: true, winner: true };
const bot = { ...player('Bot'), person: '', bot: true };

export const untimed = [bot, alice];
export const timed = [
  { ...bot, remainingMs: 0 },
  { ...alice, remainingMs: 1 },
  { ...player('Bob'), remainingMs: 65_040 },
  player('Eve'),
];

const clock = 'game-history-review-clock';

export function expectHidden() {
  expect(screen.queryAllByTestId(clock)).toHaveLength(0);
  expect(screen.queryByText('Time left')).toBeNull();
  expect(screen.queryByText('Winner')).toBeNull();
}

export function expectFinal(count: number) {
  const rail = within(screen.getByTestId('game-history-review-players'));
  const seats = rail.getAllByRole('listitem');
  expect(seats).toHaveLength(count);
  expect(seats[0]?.textContent).toContain('Alice');
  expect(seats[0]?.textContent).toContain('Winner');
  expect(seats[1]?.textContent).toContain('Bot');
  const clocks = seats.map(
    (seat) => within(seat).queryByTestId(clock)?.textContent
  );
  expect(clocks).toEqual(
    ['0:00.001', '0:00', '1:05.04', undefined].slice(0, count)
  );
}
