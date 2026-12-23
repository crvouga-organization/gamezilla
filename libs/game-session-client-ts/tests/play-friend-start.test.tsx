import { afterEach, expect, test } from 'bun:test';
import { FRAME_NO_PLAY } from '@libs/game-session-client-ts/game-frame-empty';
import type { GameSessionInput } from '@libs/game-session-shared-ts/game-session-choice';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush, untrack } from 'solid-js';
import { hostSetup, mountFrame, setupProps, setupSeat } from './frame-fixture';

afterEach(cleanup);

function mountUnseated(canStart: boolean, sent: GameSessionInput[] = []) {
  const [ready, setReady] = createSignal(false);
  untrack(() =>
    mountFrame(() =>
      setupProps({
        viewerSide: null,
        onChoose: (input) =>
          new Promise<void>((resolve) => {
            sent.push(input);

            resolve();
          }),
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
    )
  );
  return () => {
    setReady(true);
    flush();
  };
}

test('an unseated host sees the remaining blocker and can start once both players are ready', () => {
  const sent: GameSessionInput[] = [];
  const readyLastPlayer = mountUnseated(true, sent);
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
  const start = screen.getByTestId('game-session-start');
  expect(start).toBeEnabled();
  fireEvent.click(start);
  expect(sent).toEqual([{ operation: 'start' }]);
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
