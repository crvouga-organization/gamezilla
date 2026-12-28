import { afterEach, expect, test } from 'bun:test';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { GameCue } from '@platform/turn-game-shared/game-cue';
import { FirstMoveCountdown } from '@product/game-matchmaking-client/multiplayer-time-left';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import { GameCuePortProvider } from '@product/turn-game-client/game-cue-port';
import { cleanup } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import {
  frameFixture,
  MATCH,
  renderMatchFrame,
  VIEWER,
} from './multiplayer-presentation-fixture';

afterEach(cleanup);

const STARTED_MS = 1_800_000_000_000;

// regression: first-move-tick-repeated-by-update
test('updates do not repeat the tick of a second that already sounded', () => {
  const time = createHarnessClock({ startMs: STARTED_MS + 26_000 });
  const [game, setGame] = createSignal<MultiplayerGame>({
    ...MATCH,
    revision: 0,
    time_control: '5+0',
    clock_at_ms: STARTED_MS,
    white_ms: 300_000,
    black_ms: 300_000,
  });
  const cues: GameCue[] = [];
  renderMatchFrame(frameFixture(), () => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <GameCuePortProvider
        port={{
          play: (cue) => {
            cues.push(cue);
          },
        }}
      >
        <FirstMoveCountdown game={game()} viewer={VIEWER} needsSetup={false} />
      </GameCuePortProvider>
    </ClockProvider>
  ));
  flush();
  for (let updates = 0; updates < 15; updates++) {
    time.clock.advance(200);
    setGame((shown) => ({ ...shown }));
    flush();
  }
  expect(cues).toEqual(['countdown-tick', 'countdown-tick', 'countdown-final']);
});
