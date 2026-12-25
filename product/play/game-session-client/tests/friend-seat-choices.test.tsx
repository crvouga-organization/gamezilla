import { afterEach, expect, test } from 'bun:test';
import { FRAME_NO_PLAY } from '@product/game-session-client/game-frame-empty';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { hostSetup, mountFrame, setupProps, setupSeat } from './frame-fixture';

afterEach(cleanup);

const shown = (id: string): boolean => screen.queryByTestId(id) !== null;

test.each([390, 1440] as const)(
  'at %ipx seat choices expand inline in the lobby without opening a side drawer',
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
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(
      screen
        .getByTestId('game-session-black-claim')
        .closest('[data-testid="game-session-content"]')
    ).not.toBeNull();
    expect(document.querySelector('[data-component="ModalScrim"]')).toBeNull();
    expect(
      document.querySelector('[data-component="ResponsiveSurface"]')
    ).toBeNull();
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(shown('game-session-black-claim')).toBe(false);
  }
);

test('opening another seat switches the inline choices without a modal scrim', () => {
  mountFrame(() => setupProps(), 1440);
  const white = screen.getByTestId('game-session-white-choices');
  const black = screen.getByTestId('game-session-black-choices');
  fireEvent.click(white);
  expect(white).toHaveAttribute('aria-expanded', 'true');
  expect(shown('game-session-white-release')).toBe(true);
  expect(shown('game-session-black-holder')).toBe(false);
  fireEvent.click(black);
  expect(white).toHaveAttribute('aria-expanded', 'false');
  expect(black).toHaveAttribute('aria-expanded', 'true');
  expect(shown('game-session-white-release')).toBe(false);
  expect(shown('game-session-black-holder')).toBe(true);
  expect(document.querySelector('[data-component="ModalScrim"]')).toBeNull();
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
