import { afterEach, expect, test } from 'bun:test';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { GameFeedback } from '@pkgs/game-sensory-client-ts/feedback';
import { SoundEngineContext } from '@pkgs/sounds-client-ts/contexts';
import { createInMemoryAudioPlaybackPort } from '@pkgs/sounds-shared-ts/in-memory-audio-playback-port';
import { createSoundEngine } from '@pkgs/sounds-shared-ts/sound-engine';
import {
  useGameAmbience,
  useGameCuePort,
} from '@pkgs/turn-game-client-ts/game-cue-port';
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
