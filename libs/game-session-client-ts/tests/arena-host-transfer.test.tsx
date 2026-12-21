import { afterEach, expect, test } from 'bun:test';
import { FRAME_NO_PLAY } from '@libs/game-session-client-ts/game-frame-empty';
import { useArenaExpired } from '@libs/game-session-client-ts/tournament-arena';
import type { GameSessionInput } from '@libs/game-session-shared-ts/game-session-choice';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import {
  FrameScenario,
  hostSetup,
  setupProps,
  setupSeat,
} from './frame-fixture';

afterEach(cleanup);

function pendingPairing() {
  const time = createHarnessClock();
  const [host, setHost] = createSignal(false);
  const sent: GameSessionInput[] = [];
  const seats = [
    setupSeat('white', { kind: 'person', person: 'avery-id' }, 'Avery'),
    setupSeat('black', { kind: 'invitation', person: 'jordan-id' }, 'Jordan'),
  ];
  function Lobby() {
    const expired = useArenaExpired(() => 300_000);
    return (
      <FrameScenario
        mode="vs-human"
        session={() =>
          setupProps({
            viewerSide: null,
            canCreate: host(),
            play: FRAME_NO_PLAY,
            setup: hostSetup({
              seats,
              start: {
                reason: expired()
                  ? { kind: 'arena-expired' }
                  : { kind: 'invitations', count: 1 },
                canStart: false,
                readiness: null,
                hostStarts: false,
              },
            }),
            onChoose: (input) =>
              new Promise<void>((resolve) => {
                sent.push(input);

                resolve();
              }),
          })
        }
      />
    );
  }
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext viewport={{ width: 390, height: 844 }}>
        <Lobby />
      </TaskContext>
    </ClockProvider>
  ));
  return { clock: time.clock, setHost, sent };
}

test('a new space host can cancel another creator’s pending Arena pairing only after expiry', async () => {
  const { clock, setHost, sent } = pendingPairing();
  const cancel = () => screen.queryByTestId('game-session-cancel');
  setHost(true);
  clock.advance(299_999);
  flush();
  expect(cancel()).toBeNull();
  clock.advance(1);
  flush();
  expect(screen.getByTestId('game-session-cancel')).toBeEnabled();
  expect(screen.queryByTestId('game-session-start')).toBeNull();
  setHost(false);
  flush();
  expect(cancel()).toBeNull();
  setHost(true);
  flush();
  fireEvent.click(screen.getByTestId('game-session-cancel'));
  expect(sent).toEqual([]);
  fireEvent.click(screen.getByRole('button', { name: 'Keep the game' }));
  expect(sent).toEqual([]);
  fireEvent.click(screen.getByTestId('game-session-cancel'));
  fireEvent.click(screen.getByTestId('game-session-cancel-confirm'));
  await waitFor(() => expect(sent).toEqual([{ operation: 'cancel' }]));
});
