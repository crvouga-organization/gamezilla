import { describe, expect, test } from 'bun:test';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import {
  AudioPlaybackProvider,
  SoundsPreferenceProvider,
  useSoundsPreference,
} from '@platform/sounds-client/contexts';
import { MasterSoundSettings } from '@platform/sounds-client/master-settings';
import {
  createAudioPlayer,
  createAudioPlayerStatus,
  SoundEngineProvider,
  useSoundEngine,
} from '@platform/sounds-client/solid';
import { createInMemoryAudioPlaybackPort } from '@platform/sounds-shared/in-memory-audio-playback-port';
import { resolveWebAudioSource } from '@platform/sounds-shared/web-audio-playback-port';
import { SampleAction } from '@platform/ui-evidence-client/testing';
import { render, screen } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { flush } from 'solid-js';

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

function mountControls(Controls: () => JSX.Element) {
  const port = createInMemoryAudioPlaybackPort();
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
  return port;
}

async function honoursMutePreference(): Promise<void> {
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
  const port = mountControls(Controls);
  const play = screen.getByRole('button', { name: 'play' });
  const mute = screen.getByRole('button', { name: 'mute' });
  play.click();
  const playersBefore = port.players().length;
  expect(playersBefore).toBeGreaterThan(0);
  mute.click();
  flush();
  await Promise.resolve();
  await Promise.resolve();
  expect(port.playedSources()).toEqual([]);
  const created = port.players().length;
  play.click();
  expect(port.players().length).toBe(created);
}

describe('sounds solid bindings', () => {
  test('createAudioPlayerStatus reflects port status changes', () => {
    reflectsPortStatusChanges();
  });

  test(
    'muting cancels a pending effect and blocks later effects',
    honoursMutePreference
  );

  test('per-channel mute and zero volume stop current sounds without replaying them', async () => {
    function Controls() {
      const prefs = useSoundsPreference();
      const engine = useSoundEngine();
      return (
        <>
          <SampleAction
            run={() => {
              engine.playEvent('ui.press');
              engine.playEvent('game.move');
            }}
          >
            play
          </SampleAction>
          <SampleAction run={() => prefs.setInterfaceMuted(true)}>
            quiet UI
          </SampleAction>
          <SampleAction run={() => prefs.setMasterVolume(0)}>
            quiet all
          </SampleAction>
          <SampleAction
            run={() => {
              prefs.setInterfaceMuted(false);
              prefs.setMasterVolume(1);
            }}
          >
            restore
          </SampleAction>
        </>
      );
    }
    const port = mountControls(Controls);
    const click = async (name: string) => {
      screen.getByRole('button', { name }).click();
      flush();
      await Promise.resolve();
      await Promise.resolve();
    };
    const playing = () => port.players().map((p) => port.getStatus(p).playing);
    await click('play');
    expect(playing()).toEqual([true, true]);
    await click('quiet UI');
    expect(playing()).toEqual([false, true]);
    await click('quiet all');
    expect(playing()).toEqual([false, false]);
    await click('restore');
    expect(playing()).toEqual([false, false]);
    expect(port.playedSources()).toHaveLength(2);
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

test('account mute reaches the existing engine only after an explicit edit', () => {
  const writes: boolean[] = [];
  function Controls() {
    const prefs = useSoundsPreference();
    return (
      <SampleAction run={() => prefs.setMuted((muted) => !muted)}>
        toggle sound
      </SampleAction>
    );
  }
  function Connected() {
    const device = useSoundsPreference();
    return (
      <>
        <MasterSoundSettings
          sync={({ connect }) => {
            connect({
              mute: (value) => writes.push(value),
              volume: () => undefined,
            });
            return null;
          }}
        >
          <Controls />
        </MasterSoundSettings>
        <SampleAction run={() => device.setMuted(false)}>
          {device.muted() ? 'restore' : 'audible'}
        </SampleAction>
      </>
    );
  }
  mountControls(Connected);
  expect(writes).toEqual([]);
  screen.getByRole('button', { name: 'toggle sound' }).click();
  flush();
  expect(writes).toEqual([true]);
  screen.getByRole('button', { name: 'restore' }).click();
  flush();
  expect(screen.getByRole('button', { name: 'audible' })).toBeDefined();
  expect(writes).toEqual([true]);
});

test('controls respond while sync loads and send only the last edit for each setting', () => {
  const writes: (number | boolean)[] = [];
  function Controls() {
    const prefs = useSoundsPreference();
    return (
      <SampleAction
        run={() => {
          prefs.setMuted((muted) => !muted);
          prefs.setMasterVolume(0.5);
          prefs.setMasterVolume(0);
        }}
      >
        {prefs.muted() ? 'muted' : 'audible'}
      </SampleAction>
    );
  }
  mountControls(() => (
    <MasterSoundSettings
      sync={({ connect }) => (
        <SampleAction
          run={() =>
            connect({
              mute: (value) => writes.push(value),
              volume: (value) => writes.push(value),
            })
          }
        >
          connect
        </SampleAction>
      )}
    >
      <Controls />
    </MasterSoundSettings>
  ));
  screen.getByRole('button', { name: 'audible' }).click();
  flush();
  screen.getByRole('button', { name: 'muted' }).click();
  flush();
  expect(writes).toEqual([]);
  screen.getByRole('button', { name: 'connect' }).click();
  expect(writes).toEqual([false, 0]);
});
