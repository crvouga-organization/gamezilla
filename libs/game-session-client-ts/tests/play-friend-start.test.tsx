import { afterEach, expect, test } from 'bun:test';
import { FRAME_NO_PLAY } from '@libs/game-session-client-ts/game-frame-empty';
import { cleanup, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { hostSetup, mountFrame, setupProps, setupSeat } from './frame-fixture';

afterEach(cleanup);

function mountUnseated(canStart: boolean) {
  const [ready, setReady] = createSignal(false);
  mountFrame(() =>
    setupProps({
      viewerSide: null,
      play: { ...FRAME_NO_PLAY, canCancel: canStart },
      setup: hostSetup({
        seats: [
          setupSeat('white', { kind: 'person', person: 'a' }, 'avery', {
            ready: true,
          }),
          setupSeat('black', { kind: 'person', person: 'j' }, 'jordan', {
            ready: ready(),
          }),
        ],
        start: {
          reason: ready() ? null : { kind: 'unready', count: 1 },
          hostStarts: false,
          readiness: null,
          canStart,
        },
      }),
    })
  );
  return () => {
    setReady(true);
    flush();
  };
}

test('an unseated host sees the remaining blocker and can start once both players are ready', () => {
  const readyLastPlayer = mountUnseated(true);
  expect(screen.queryByTestId('game-session-host-starts')).toBeNull();
  expect(screen.getByTestId('game-session-startable').textContent).toBe(
    'Waiting for 1 person to be ready.'
  );
  expect(screen.getByTestId('game-session-start')).toBeDisabled();
  readyLastPlayer();
  expect(screen.queryByTestId('game-session-host-starts')).toBeNull();
  expect(screen.getByTestId('game-session-startable').textContent).toBe(
    'Ready to start.'
  );
  expect(screen.getByTestId('game-session-start')).toBeEnabled();
});

test('a spectator still waits for the host after both players are ready', () => {
  const readyLastPlayer = mountUnseated(false);
  expect(screen.queryByTestId('game-session-start')).toBeNull();
  readyLastPlayer();
  expect(screen.getByTestId('game-session-host-starts').textContent).toBe(
    'Waiting for the host to start.'
  );
  expect(screen.queryByTestId('game-session-start')).toBeNull();
});
