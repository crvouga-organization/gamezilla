import { afterEach, expect, test } from 'bun:test';
import { FRAME_NO_PLAY } from '@product/game-session-client/game-frame-empty';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { hostSetup, mountFrame, setupProps, setupSeat } from './frame-fixture';

afterEach(cleanup);

const shown = (id: string): boolean => screen.queryByTestId(id) !== null;

test.each([390, 1440] as const)(
  'at %ipx seat choices open in a separate dialog and dismiss without changing the seat',
  (width) => {
    mountFrame(
      () =>
        setupProps({
          viewerSide: null,
          play: FRAME_NO_PLAY,
          setup: hostSetup({
            takeSeat: 'black',
            seats: [
              setupSeat('white', { kind: 'person', person: 'a' }, 'avery', {
                host: true,
              }),
              setupSeat('black', { kind: 'open' }, 'Open seat', {
                canSit: true,
              }),
            ],
          }),
        }),
      width
    );
    const trigger = screen.getByTestId('game-session-black-choices');
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(trigger);
    const claim = screen.getByTestId('game-session-black-claim');
    expect(screen.getByRole('dialog').contains(claim)).toBe(true);
    expect(trigger.contains(claim)).toBe(false);
    fireEvent.click(screen.getByTestId('game-session-seat-close'));
    expect(shown('game-session-black-claim')).toBe(false);
  }
);

test('reopening the editor for another seat only shows its choices', () => {
  mountFrame(() => setupProps(), 1440);
  const white = screen.getByTestId('game-session-white-choices');
  const black = screen.getByTestId('game-session-black-choices');
  fireEvent.click(white);
  expect(shown('game-session-white-release')).toBe(true);
  expect(shown('game-session-black-holder')).toBe(false);
  fireEvent.click(screen.getByTestId('game-session-seat-close'));
  fireEvent.click(black);
  expect(shown('game-session-white-release')).toBe(false);
  expect(shown('game-session-black-holder')).toBe(true);
});

test('an invited seat answered from the dock does not open an empty seat disclosure', () => {
  mountFrame(() =>
    setupProps({
      viewerSide: null,
      play: FRAME_NO_PLAY,
      setup: hostSetup({
        seats: [
          setupSeat('white', { kind: 'person', person: 'a' }, 'avery', {
            host: true,
            ready: true,
          }),
          setupSeat('black', { kind: 'invitation', person: 'j' }, 'jordan', {
            invitation: {
              mine: true,
              inviter: 'a',
              inviterName: 'avery',
              canAnswer: true,
              canRevoke: false,
            },
          }),
        ],
      }),
    })
  );
  expect(shown('game-session-black-choices')).toBe(false);
  expect(screen.getByTestId('game-session-black').tagName).not.toBe('BUTTON');
});
