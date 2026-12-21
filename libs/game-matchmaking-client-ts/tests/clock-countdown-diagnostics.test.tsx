import { afterEach, expect, test } from 'bun:test';
import { useClockCountdown } from '@libs/game-matchmaking-client-ts/use-low-on-time';
import type { MultiplayerGame } from '@libs/game-matchmaking-shared-ts/game-state';
import { observeSolidDiagnostics } from '@pkgs/bun-test-solid-client-ts/diagnostics';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import {
  SyncEngineProvider,
  useSyncEngineInstance,
} from '@pkgs/sync-engine-client-ts/sync-engine-context';
import { INITIAL_SYNC_STATUS } from '@pkgs/sync-engine-client-ts/sync-status';
import { GameCuePortProvider } from '@pkgs/turn-game-client-ts/game-cue-port';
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
