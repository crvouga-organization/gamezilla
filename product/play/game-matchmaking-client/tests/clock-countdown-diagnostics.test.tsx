import { afterEach, expect, test } from 'bun:test';
import { observeSolidDiagnostics } from '@platform/bun-test-solid-client/diagnostics';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import {
  SyncEngineProvider,
  useSyncEngineInstance,
} from '@platform/sync-engine-client/sync-engine-context';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-snapshots-client/sync-status';
import { useClockCountdown } from '@product/game-matchmaking-client/use-low-on-time';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import { GameCuePortProvider } from '@product/turn-game-client/game-cue-port';
import { cleanup } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import {
  frameFixture,
  MATCH,
  renderMatchFrame,
} from './multiplayer-presentation-fixture';

afterEach(cleanup);

test('useClockCountdown plays countdown cues without triggering Solid untracked-read diagnostics', () => {
  const finish = observeSolidDiagnostics();
  const time = createHarnessClock();
  const cues: string[] = [];
  const game: MultiplayerGame = {
    ...MATCH,
    revision: 2,
    pgn: '1. e4 e5',
    time_control: '5+0',
    clock_at_ms: time.clock.now(),
    white_ms: 5_500,
    black_ms: 300_000,
  };
  const onlineStatus = {
    getSnapshot: () => ({ ...INITIAL_SYNC_STATUS, online: true }),
    subscribe: () => () => undefined,
  };

  function Probe() {
    useClockCountdown({
      game: () => game,
      myId: () => game.white_id,
    });
    return null;
  }

  try {
    renderMatchFrame(frameFixture(), () => (
      <ClockProvider clock={time.clock} timers={time.timers}>
        <SyncEngineProvider
          value={{ ...useSyncEngineInstance(), status: onlineStatus }}
        >
          <GameCuePortProvider
            port={{
              play: (cue) => {
                cues.push(cue);
              },
            }}
          >
            <Probe />
          </GameCuePortProvider>
        </SyncEngineProvider>
      </ClockProvider>
    ));
    flush();
    time.clock.advance(1_500);
    flush();
    time.clock.advance(1_000);
    flush();
    expect(cues.length).toBeGreaterThanOrEqual(2);
  } finally {
    cleanup();
    finish();
  }
});
