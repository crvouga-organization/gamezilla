import { afterEach, expect, test } from 'bun:test';
import type { GameSessionScreenViewProps } from '@libs/game-session-client-ts/game-session-screen-view';
import { Observation } from '@pkgs/ui-evidence-client-ts/testing';
import { cleanup, screen } from '@solidjs/testing-library';
import { hostSetup, mountFrame, setupProps } from './frame-fixture';

afterEach(cleanup);

function arranging(state: {
  complete: boolean;
  ready?: boolean;
}): GameSessionScreenViewProps {
  const ready = state.ready === true;
  return setupProps({
    setupBoard: <Observation testId="story-setup-board" subject="result" />,
    setup: hostSetup({
      privateSetup: { complete: state.complete, locked: ready },
      start: {
        reason: { kind: 'unready', count: 1 },
        hostStarts: false,
        readiness: { ready, blocked: !state.complete },
        canStart: true,
      },
    }),
  });
}

function dock(): HTMLElement {
  const found = document.querySelector<HTMLElement>(
    '[data-component="GameLobbyDock"]'
  );
  if (found === null) throw new Error('The private setup has no dock');
  return found;
}

// regression: private-setup-dock-covers-placement
test.each([390, 1440] as const)(
  'at %ipx the private board is inline and clear of the dock',
  (width) => {
    mountFrame(() => arranging({ complete: false }), width);
    const board = screen.getByTestId('story-setup-board');
    expect(dock().contains(board)).toBe(false);
    expect(board.closest('[role="dialog"]')).toBeNull();
    expect(screen.getByTestId('game-session-setup-random')).toBeDefined();
    expect(screen.queryByTestId('game-session-setup-done')).toBeNull();
    expect(
      screen.getByTestId('game-session-ready').hasAttribute('disabled')
    ).toBe(true);
  }
);

test('the player can confirm a complete board directly', () => {
  mountFrame(() => arranging({ complete: true }));
  const ready = screen.getByTestId('game-session-ready');
  expect(dock().contains(ready)).toBe(true);
  expect(ready.dataset['variant']).toBe('solid');
  expect(ready.hasAttribute('disabled')).toBe(false);
});

test('the ready player can unlock their board but cannot shuffle it', () => {
  mountFrame(() => arranging({ complete: true, ready: true }));
  expect(screen.getByTestId('game-session-ready').textContent).toBe(
    "I'm not ready"
  );
  expect(screen.getByTestId('story-setup-board')).toBeDefined();
  expect(screen.queryByTestId('game-session-setup-random')).toBeNull();
});
