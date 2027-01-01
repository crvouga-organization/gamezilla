import { afterEach, expect, test } from 'bun:test';
import { Observation } from '@platform/ui-evidence-client/testing';
import { FRAME_NO_PLAY } from '@product/game-session-client/game-frame-empty';
import type { GameSessionScreenViewProps } from '@product/game-session-client/game-session-screen-view';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { frameProps, mountFrame, setupProps } from './frame-fixture';

afterEach(cleanup);

function arranging(state: {
  complete: boolean;
  ready?: boolean;
  manyPlayers?: boolean;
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
      manyPlayers: state.manyPlayers === true,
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
    const ready = screen.getByTestId('game-session-setup-choose');
    expect(ready).toBeDisabled();
    expect(ready).toHaveAccessibleDescription(
      'Finish your setup or choose Shuffle first.'
    );
  }
);

test('reconnecting a complete setup clears the reason holding both controls', () => {
  const [online, connect] = createSignal(false);
  mountFrame(() => ({
    ...arranging({ complete: true }),
    connection: online() ? 'online' : 'needed',
  }));
  const controls = () => [
    screen.getByTestId('game-session-setup-random'),
    screen.getByTestId('game-session-setup-choose'),
  ];
  for (const control of controls()) {
    expect(control).toBeDisabled();
    expect(control).toHaveAccessibleDescription(
      'Reconnect to change or confirm your setup.'
    );
  }
  connect(true);
  flush();
  for (const control of controls()) {
    expect(control).toBeEnabled();
    expect(control).not.toHaveAttribute('aria-describedby');
  }
});

test('the player can randomize and confirm a complete board in the play stage', () => {
  const calls: string[] = [];
  mountFrame(() =>
    arranging({
      complete: true,
      onRandomSetup: async () => {
        calls.push('random');
      },
      onChooseSetup: async () => {
        calls.push('choose');
      },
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
    'Ready. Waiting for your opponent.'
  );
});

test('a ready player at a larger table waits for the other players', () => {
  mountFrame(() =>
    arranging({ complete: true, ready: true, manyPlayers: true })
  );
  expect(screen.getByTestId('game-session-setup-status').textContent).toBe(
    'Ready. Waiting for other players.'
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
