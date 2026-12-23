import { afterEach, expect, test } from 'bun:test';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { GameFeedback } from '@platform/game-sensory-client/feedback';
import { SoundEngineContext } from '@platform/sounds-client/contexts';
import { createInMemoryAudioPlaybackPort } from '@platform/sounds-shared/in-memory-audio-playback-port';
import { createSoundEngine } from '@platform/sounds-shared/sound-engine';
import {
  useGameAmbience,
  useGameCuePort,
} from '@platform/turn-game-client/game-cue-port';
import { cleanup, render } from '@solidjs/testing-library';
import { flush } from 'solid-js';

afterEach(cleanup);

test('GameFeedback plays gameplay cues without starting game music', async () => {
  const { clock, timers } = createHarnessClock();
  const audio = createInMemoryAudioPlaybackPort();
  const baseEngine = createSoundEngine({ audio, now: clock.now });
  const startedMusic: string[] = [];
  const startedAmbience: string[] = [];
  const playedEvents: string[] = [];
  const engine = {
    ...baseEngine,
    playEvent: (...args: Parameters<typeof baseEngine.playEvent>) => {
      playedEvents.push(args[0]);
      return baseEngine.playEvent(...args);
    },
    startMusic: (...args: Parameters<typeof baseEngine.startMusic>) => {
      startedMusic.push(args[0]);
      return baseEngine.startMusic(...args);
    },
    startAmbience: (...args: Parameters<typeof baseEngine.startAmbience>) => {
      startedAmbience.push(args[0]);
      return baseEngine.startAmbience(...args);
    },
  };

  function Harness() {
    useGameAmbience(() => 'battleship-ocean');
    const cues = useGameCuePort();
    cues.play('sonar-ping');
    return null;
  }

  render(() => (
    <ClockProvider clock={clock} timers={timers}>
      <SoundEngineContext.Provider value={() => engine}>
        <GameFeedback>
          <Harness />
        </GameFeedback>
      </SoundEngineContext.Provider>
    </ClockProvider>
  ));
  flush();
  await Promise.resolve();

  expect(startedMusic).toEqual([]);
  expect(startedAmbience).toEqual([]);
  expect(playedEvents).toEqual(['game.sonar-ping']);
  engine.dispose();
});
