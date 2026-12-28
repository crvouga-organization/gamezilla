import { afterEach, expect, test } from 'bun:test';
import { FRAME_NO_PLAY } from '@product/game-session-client/game-frame-empty';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import {
  HOST_CHOICES,
  hostSetup,
  mountFrame,
  setupProps,
  setupSeat,
} from './frame-fixture';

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

test.each([
  [true, 'Sit hereYou move from First side'],
  [false, 'Sit here'],
] as const)(
  'an open seat says which one is given up for it (has a seat: %p)',
  (own, text) => {
    mountFrame(() =>
      setupProps({
        setup: hostSetup({
          seats: [
            setupSeat('white', { kind: 'person', person: 'a' }, 'avery', {
              own,
            }),
            setupSeat('black', { kind: 'open' }, 'Open seat', {
              canSit: true,
            }),
          ],
        }),
      })
    );
    fireEvent.click(screen.getByTestId('game-session-black-choices'));
    expect(screen.getByTestId('game-session-black-claim').textContent).toBe(
      text
    );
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

test.each([390, 1440])(
  'at %ipx a solo host can share from an open seat before getting ready',
  (width) => {
    const actions: string[] = [];
    mountFrame(
      () =>
        setupProps({
          phase: 'none',
          canCreate: true,
          onShare: () => actions.push('share'),
          onChallenge: async () => {
            actions.push('challenge');
          },
          setup: hostSetup({
            seats: [
              setupSeat(
                'white',
                { kind: 'person', person: 'avery-id' },
                'Avery',
                { own: true, host: true }
              ),
              setupSeat('black', { kind: 'open' }, 'Open seat', {
                choices: {
                  ...HOST_CHOICES,
                  invitees: [
                    { person: 'avery-id', plainName: 'Avery', disabled: true },
                  ],
                },
              }),
            ],
          }),
        }),
      width
    );
    const seat = screen.getByTestId('game-session-black-choices');
    expect(seat).toHaveTextContent('Invite a friend');
    fireEvent.click(seat);
    expect(shown('game-session-black-seated')).toBe(false);
    fireEvent.click(screen.getByTestId('game-session-black-share'));
    expect(actions).toEqual(['share']);
    expect(shown('game-session-black-holder')).toBe(false);
    expect(screen.getByTestId('game-session-create')).toHaveTextContent(
      "I'm ready"
    );
  }
);
