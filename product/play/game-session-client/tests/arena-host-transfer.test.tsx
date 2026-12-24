import { afterEach, expect, test } from 'bun:test';
import { FRAME_NO_PLAY } from '@product/game-session-client/game-frame-empty';
import { useArenaExpired } from '@product/game-session-client/tournament-arena';
import type { GameSessionInput } from '@product/game-session-shared/game-session-choice';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import {
  FrameScenario,
  hostSetup,
  setupProps,
  setupSeat,
} from './frame-fixture';
import { SyncedClock } from './synced-clock-fixture';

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
            onChoose: async (input) => {
              sent.push(input);
            },
          })
        }
      />
    );
  }
  renderWithI18n(() => (
    <SyncedClock time={time}>
      <TaskContext viewport={{ width: 390, height: 844 }}>
        <Lobby />
      </TaskContext>
    </SyncedClock>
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
