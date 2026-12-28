import { afterEach, expect, test } from 'bun:test';
import type { GameCue } from '@platform/turn-game-shared/game-cue';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { PongBoard } from '@product/pong-client/pong-board';
import { pongConfig } from '@product/pong-shared/pong-config';
import { pongPositionCodec } from '@product/pong-shared/pong-game';
import { initialPongState } from '@product/pong-shared/pong-state';
import { GameCuePortProvider } from '@product/turn-game-client/game-cue-port';
import { cleanup } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { renderOnDevice } from './render';

afterEach(cleanup);

const start = initialPongState(pongConfig(), () => 0);

function courtWithSound() {
  const [countdown, setCountdown] = createSignal(start.countdown);
  const cues: GameCue[] = [];
  renderOnDevice(() => (
    <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
      <GameCuePortProvider
        port={{
          play: (cue) => {
            cues.push(cue);
          },
        }}
      >
        <PongBoard
          position={pongPositionCodec.encode({
            ...start,
            countdown: countdown(),
          })}
          orientation="white"
          interactive
          sound
          syncKey={0}
          testId="pong"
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
  return { cues, setCountdown };
}

// regression: countdown-tick-plays-every-frame
test('the countdown before a serve ticks once per second, not once per frame', () => {
  const { cues, setCountdown } = courtWithSound();
  for (let left = start.countdown - 1; left > 0; left--) {
    setCountdown(left);
    flush();
  }
  expect(cues).toEqual(['countdown-tick', 'countdown-tick', 'countdown-final']);
});
