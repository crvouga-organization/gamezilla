import { afterEach, expect, test } from 'bun:test';
import { FRAME_NO_PLAY } from '@libs/game-session-client-ts/game-frame-empty';
import type { GameSessionScreenViewProps } from '@libs/game-session-client-ts/game-session-screen-view';
import { Observation } from '@pkgs/ui-evidence-client-ts/testing';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { frameProps, mountFrame, setupProps } from './frame-fixture';

afterEach(cleanup);

function arranging(state: {
  complete: boolean;
  ready?: boolean;
  onRandomSetup?: () => Promise<void>;
  onChooseSetup?: () => Promise<void>;
}): GameSessionScreenViewProps {
  const ready = state.ready === true;
  return frameProps({
    phase: 'active',
    play: { ...FRAME_NO_PLAY, canCancel: true },
    setupBoard: <Observation testId="story-setup-board" subject="result" />,
    playSetup: {
      showBoard: true,
      choosing: !ready,
      complete: state.complete,
      ready,
      allReady: false,
      locked: ready,
      manyPlayers: false,
    },
    ...(state.onRandomSetup ? { onRandomSetup: state.onRandomSetup } : {}),
    ...(state.onChooseSetup ? { onChooseSetup: state.onChooseSetup } : {}),
  });
}

// regression: private-setup-dock-covers-placement
test.each([390, 1440] as const)(
  'at %ipx the private board renders in the active play stage with setup commands',
  (width) => {
    mountFrame(() => arranging({ complete: false }), width);
    const board = screen.getByTestId('story-setup-board');
    expect(board.closest('[role="dialog"]')).toBeNull();
    expect(screen.getByTestId('game-session-setup-random')).toBeDefined();
    expect(screen.getByTestId('game-session-setup-status').textContent).toBe(
      'Your private setup is incomplete.'
    );
    expect(
      screen.getByTestId('game-session-setup-choose').hasAttribute('disabled')
    ).toBe(true);
  }
);

test('the player can randomize and confirm a complete board in the play stage', () => {
  const calls: string[] = [];
  mountFrame(() =>
    arranging({
      complete: true,
      onRandomSetup: () =>
        new Promise<void>((resolve) => {
          calls.push('random');

          resolve();
        }),
      onChooseSetup: () =>
        new Promise<void>((resolve) => {
          calls.push('choose');

          resolve();
        }),
    })
  );
  const choose = screen.getByTestId('game-session-setup-choose');
  expect(choose.dataset['variant']).toBe('solid');
  expect(choose.hasAttribute('disabled')).toBe(false);
  fireEvent.click(screen.getByTestId('game-session-setup-random'));
  fireEvent.click(choose);
  expect(calls).toEqual(['random', 'choose']);
});

test('once confirmed, setup commands hide and waiting status appears', () => {
  mountFrame(() => arranging({ complete: true, ready: true }));
  expect(screen.getByTestId('story-setup-board')).toBeDefined();
  expect(screen.queryByTestId('game-session-setup-random')).toBeNull();
  expect(screen.queryByTestId('game-session-setup-choose')).toBeNull();
  expect(screen.getByTestId('game-session-setup-status').textContent).toBe(
    'You are ready. Waiting for the other player.'
  );
});

test('a lobby setup screen never renders a private setup board', () => {
  mountFrame(() =>
    setupProps({
      setupBoard: <Observation testId="story-setup-board" subject="result" />,
    })
  );
  expect(screen.queryByTestId('story-setup-board')).toBeNull();
  expect(screen.queryByTestId('game-session-setup-random')).toBeNull();
});
