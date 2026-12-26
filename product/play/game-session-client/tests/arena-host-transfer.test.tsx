import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { FRAME_NO_PLAY } from '@product/game-session-client/game-frame-empty';
import { canCancelSetup } from '@product/game-session-client/setup-return';
import { useArenaExpired } from '@product/game-session-client/tournament-arena';
import { cleanup, screen } from '@solidjs/testing-library';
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
  let eligible = () => false;
  const seats = [
    setupSeat('white', { kind: 'person', person: 'avery-id' }, 'Avery'),
    setupSeat('black', { kind: 'invitation', person: 'jordan-id' }, 'Jordan'),
  ];
  function Lobby() {
    const expired = useArenaExpired(() => 300_000);
    eligible = () => canCancelSetup(false, expired(), host());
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
  return { clock: time.clock, setHost, eligible };
}

test('a new space host can cancel another creator’s pending Arena pairing only after expiry', () => {
  const { clock, setHost, eligible } = pendingPairing();

  setHost(true);
  clock.advance(299_999);
  flush();
  expect(eligible()).toBe(false);
  clock.advance(1);
  flush();
  expect(eligible()).toBe(true);
  expect(screen.queryByTestId('game-session-start')).toBeNull();
  setHost(false);
  flush();
  expect(eligible()).toBe(false);
  setHost(true);
  flush();
  expect(eligible()).toBe(true);
  expect(screen.queryByTestId('game-session-cancel')).toBeNull();
});
