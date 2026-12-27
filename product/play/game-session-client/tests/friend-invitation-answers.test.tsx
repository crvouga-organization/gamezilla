import { afterEach, expect, test } from 'bun:test';
import { moverName } from '@product/game-session-client/game-frame-play-line';
import { cleanup, screen } from '@solidjs/testing-library';
import {
  HOST_CHOICES,
  hostSetup,
  mountFrame,
  playSeat,
  setupProps,
  setupSeat,
} from './frame-fixture';

afterEach(cleanup);

function openTable(declined: { person: string; plainName: string }[]) {
  mountFrame(() =>
    setupProps({
      setup: hostSetup({
        declined,
        seats: [
          setupSeat('white', { kind: 'person', person: 'avery-id' }, 'avery', {
            host: true,
            own: true,
            ready: true,
          }),
          setupSeat('black', { kind: 'open' }, 'Open seat', {
            choices: HOST_CHOICES,
          }),
        ],
      }),
    })
  );
}

// regression: declined-invitation-untold
test('the host is told who declined and that the seat is open again', () => {
  openTable([{ person: 'jordan-id', plainName: 'jordan' }]);
  const told = screen.getByTestId('game-session-declined');
  expect(told.textContent).toContain('jordan');
  expect(told.textContent).toContain(
    'declined your invitation. The seat is open again.'
  );
});

test('a table nobody declined says nothing about invitations', () => {
  openTable([]);
  expect(screen.queryByTestId('game-session-declined')).toBeNull();
});

test('a name too long for the turn line gives way to the side it plays', () => {
  const table = (name: string) => ({
    shape: 'strip' as const,
    near: playSeat('white', name, { deciding: true, sideLabel: 'White' }),
    others: [playSeat('black', 'jordan')],
  });
  expect(moverName(table('avery'))).toBe('avery');
  expect(moverName(table('TotalDonkey6491'))).toBe('White');
});
