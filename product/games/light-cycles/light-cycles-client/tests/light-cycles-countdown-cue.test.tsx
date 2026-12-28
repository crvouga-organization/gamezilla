import { afterEach, expect, test } from 'bun:test';
import type { GameCue } from '@platform/turn-game-shared/game-cue';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { LightCyclesBoardView } from '@product/light-cycles-client/light-cycles-board-view';
import { lightCyclesConfig } from '@product/light-cycles-shared/light-cycles-config';
import {
  lightCyclesPositionCodec,
  lightCyclesStart,
} from '@product/light-cycles-shared/light-cycles-position';
import { GameCuePortProvider } from '@product/turn-game-client/game-cue-port';
import { cleanup } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { renderInDevice } from './render-in-device';

afterEach(cleanup);

const start = lightCyclesStart(2, 3);

function arenaWithSound() {
  const [tick, setTick] = createSignal(start.phaseTick);
  const cues: GameCue[] = [];
  renderInDevice(() => (
    <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
      <GameCuePortProvider
        port={{
          play: (cue) => {
            cues.push(cue);
          },
        }}
      >
        <LightCyclesBoardView
          position={lightCyclesPositionCodec(2).encode({
            ...start,
            phaseTick: tick(),
          })}
          orientation="white"
          interactive
          sound
          syncKey={0}
          testId="arena"
          setup={null}
          hand={null}
          committed={[]}
          commitment={null}
          onAction={() => undefined}
          simulation={{
            paused: false,
            stale: false,
            sides: ['white'],
            onInput: () => undefined,
            onRelease: () => undefined,
          }}
        />
      </GameCuePortProvider>
    </TaskContext>
  ));
  flush();
  return { cues, setTick };
}

test('the countdown before a round ticks once per second, not once per frame', () => {
  const { cues, setTick } = arenaWithSound();
  const { countdownTicks } = lightCyclesConfig();
  for (let tick = 1; tick < countdownTicks; tick++) {
    setTick(tick);
    flush();
  }
  expect(cues).toEqual(['countdown-tick', 'countdown-tick', 'countdown-final']);
});
