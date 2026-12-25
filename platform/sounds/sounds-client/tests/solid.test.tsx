import { describe, expect, test } from 'bun:test';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import {
  AudioPlaybackProvider,
  createAudioPlayer,
  createAudioPlayerStatus,
  SoundEngineProvider,
  SoundsPreferenceProvider,
  useSoundEngine,
  useSoundsPreference,
} from '@platform/sounds-client/solid';
import { createInMemoryAudioPlaybackPort } from '@platform/sounds-shared/in-memory-audio-playback-port';
import { resolveWebAudioSource } from '@platform/sounds-shared/web-audio-playback-port';
import { SampleAction } from '@platform/ui-evidence-client/testing';
import { render, screen } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';

function Shell(props: { readonly children: JSX.Element }): JSX.Element {
  const { clock, timers } = createHarnessClock();
  return (
    <ClockProvider clock={clock} timers={timers}>
      {props.children}
    </ClockProvider>
  );
}

function reflectsPortStatusChanges(): void {
  const port = createInMemoryAudioPlaybackPort();
  function Probe() {
    const player = createAudioPlayer('sfx.mp3');
    const status = createAudioPlayerStatus(player);
    return (
      <SampleAction run={() => void player.play()}>
        {status().playing ? 'playing' : 'paused'}
      </SampleAction>
    );
  }
  const { unmount } = render(() => (
    <AudioPlaybackProvider value={port}>
      <Probe />
    </AudioPlaybackProvider>
  ));
  const button = screen.getByRole('button');
  expect(button).toHaveTextContent('paused');
  button.click();
  expect(button).toHaveTextContent('playing');
  unmount();
  const [first] = port.players();
  expect(first).toBeDefined();
  if (first !== undefined) expect(port.getStatus(first).isLoaded).toBe(false);
}

function honoursMutePreference(): void {
  const port = createInMemoryAudioPlaybackPort();
  function Controls() {
    const prefs = useSoundsPreference();
    const engine = useSoundEngine();
    return (
      <>
        <SampleAction run={() => engine.play('ui.switch.soft')}>
          play
        </SampleAction>
        <SampleAction run={() => prefs.setMuted(true)}>mute</SampleAction>
      </>
    );
  }
  render(() => (
    <Shell>
      <AudioPlaybackProvider value={port}>
        <SoundsPreferenceProvider>
          <SoundEngineProvider>
            <Controls />
          </SoundEngineProvider>
        </SoundsPreferenceProvider>
      </AudioPlaybackProvider>
    </Shell>
  ));
  const play = screen.getByRole('button', { name: 'play' });
  const mute = screen.getByRole('button', { name: 'mute' });
  play.click();
  const playersBefore = port.players().length;
  expect(playersBefore).toBeGreaterThan(0);
  mute.click();
  const created = port.players().length;
  play.click();
  expect(port.players().length).toBe(created);
}

describe('sounds solid bindings', () => {
  test('createAudioPlayerStatus reflects port status changes', () => {
    reflectsPortStatusChanges();
  });

  test('sound engine honours the mute preference', () => {
    honoursMutePreference();
  });
});

describe('resolveWebAudioSource', () => {
  test('accepts strings, URLs and { uri } records', () => {
    expect(resolveWebAudioSource('a.mp3')).toBe('a.mp3');
    expect(resolveWebAudioSource(new URL('https://x/y.mp3'))).toBe(
      'https://x/y.mp3'
    );
    expect(resolveWebAudioSource({ uri: 'b.mp3' })).toBe('b.mp3');
    expect(resolveWebAudioSource(42)).toBeNull();
  });
});
