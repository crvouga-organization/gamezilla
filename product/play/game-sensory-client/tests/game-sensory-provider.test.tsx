import { afterEach, expect, spyOn, test } from 'bun:test';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createRecordingHaptics } from '@platform/device-shared/haptics';
import { SoundEngineContext } from '@platform/sounds-client/contexts';
import { createInMemoryAudioPlaybackPort } from '@platform/sounds-shared/in-memory-audio-playback-port';
import { createSoundEngine } from '@platform/sounds-shared/sound-engine';
import { GameFeedback } from '@product/game-sensory-client/feedback';
import {
  type GameCuePort,
  useGameAmbience,
  useGameCuePort,
} from '@product/turn-game-client/game-cue-port';
import { cleanup, render } from '@solidjs/testing-library';
import { flush } from 'solid-js';

afterEach(cleanup);

function visibleGame() {
  const { clock, timers } = createHarnessClock();
  const audio = createInMemoryAudioPlaybackPort();
  const engine = createSoundEngine({ audio, now: clock.now });
  const sounds = spyOn(engine, 'playEvent');
  const haptics = createRecordingHaptics();
  const listeners = new Set<() => void>();
  let visible = true;
  const visibility = {
    isVisible: () => visible,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const ports: GameCuePort[] = [];
  function Player() {
    ports.push(useGameCuePort());
    return null;
  }
  const view = render(() => (
    <ClockProvider clock={clock} timers={timers} visibility={visibility}>
      <SoundEngineContext.Provider value={() => engine}>
        <GameFeedback haptics={haptics}>
          <Player />
        </GameFeedback>
      </SoundEngineContext.Provider>
    </ClockProvider>
  ));
  flush();
  const [cues] = ports;
  if (!cues) throw new Error('No game cue port');
  return {
    cues,
    clock,
    sounds,
    haptics,
    listeners,
    show(next: boolean) {
      visible = next;
      for (const listener of listeners) listener();
    },
    dispose() {
      view.unmount();
      engine.dispose();
    },
  };
}

for (const stage of ['hidden', 'queued', 'scheduled'] as const) {
  test(`game feedback drops ${stage} endings across a visibility change`, async () => {
    const game = visibleGame();
    try {
      if (stage === 'hidden') game.show(false);
      game.cues.play('checkmate');
      game.cues.play('win');
      if (stage === 'queued') game.show(false);
      await Promise.resolve();
      game.clock.advance(150);
      if (stage === 'scheduled') game.show(false);
      game.cues.feel?.('win');
      game.clock.advance(150);
      game.show(true);
      await Promise.resolve();
      game.clock.advance(1000);
      expect(game.sounds).not.toHaveBeenCalled();
      expect(game.haptics.calls).toEqual([]);
      game.cues.play('checkmate');
      game.cues.play('win');
      await Promise.resolve();
      game.clock.advance(1000);
      expect(game.sounds.mock.calls.map(([event]) => event)).toEqual([
        'game.checkmate',
        'game.win',
      ]);
      expect(game.haptics.calls).toEqual(['heavy', 'success']);
    } finally {
      game.dispose();
    }
    expect(game.listeners.size).toBe(0);
  });
}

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
