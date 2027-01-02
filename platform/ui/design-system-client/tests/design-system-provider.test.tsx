import { beforeAll, describe, expect, test } from 'bun:test';
import { prefetchDeferred } from '@platform/async-shared/deferred';
import { observeSolidDiagnostics } from '@platform/bun-test-solid-client/diagnostics';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import {
  ClockProvider,
  type VisibilityPort,
} from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { useOptionalHaptics } from '@platform/device-client/solid';
import { createRecordingHaptics } from '@platform/device-shared/haptics';
import { useSoundsPreference } from '@platform/sounds-client/contexts';
import { createInMemoryAudioPlaybackPort } from '@platform/sounds-shared/in-memory-audio-playback-port';
import { recordAudioPlayback } from '@platform/sounds-shared/recording-audio-playback-port';
import { soundUrlsForEvent } from '@platform/sounds-shared/sound-evidence';
import { perceptualVolumeGain } from '@platform/sounds-shared/volume-curve';
import { BottomTabBar } from '@platform/ui-client/bottom-tab-bar';
import { Button } from '@platform/ui-client/button';
import { HouseIcon, SearchIcon } from '@platform/ui-client/icons';
import { MenuSection } from '@platform/ui-client/menu-section';
import { SurfaceStackProvider } from '@platform/ui-client/surface-stack';
import { TextLink } from '@platform/ui-client/text-link';
import { useUiCue } from '@platform/ui-client/theme-context';
import { Options } from '@platform/ui-semantic-client/semantic-collection';
import { fireEvent, screen } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createEffect, createSignal, flush } from 'solid-js';
import { DeviceFeedback } from '../src/application-host-runtime';
import { usePreferenceTasks } from '../src/design-system-commands';
import { DesignSystemProvider } from '../src/design-system-provider';
import { useHapticsControlState } from '../src/haptics-preference';
import { HapticsPreferenceRow } from '../src/preference-switches';
import { SoundPreferenceRows } from '../src/sound-controls';

// Menus open in the same turn as the press; load their panel first.
beforeAll(prefetchDeferred);

function Controls(): JSX.Element {
  const cue = useUiCue();
  const preference = useSoundsPreference();
  return (
    <>
      <button type="button" onClick={() => cue('press-primary')}>
        press
      </button>
      <button type="button" onClick={() => preference.setMuted(true)}>
        mute
      </button>
      <button type="button" onClick={() => preference.setMasterVolume(0)}>
        silence
      </button>
      <button type="button" onClick={() => preference.setMasterVolume(0.4)}>
        quieter
      </button>
    </>
  );
}

function SavedNotice(): JSX.Element {
  const cue = useUiCue();
  const [saved, setSaved] = createSignal(false);
  createEffect(saved, (isSaved) => {
    if (!isSaved) return;
    cue('press');
    cue('success');
  });
  return (
    <button type="button" onClick={() => setSaved(true)}>
      save
    </button>
  );
}

function mountDesignSystem(
  content: () => JSX.Element = Controls,
  options: {
    readonly reducedMotion?: boolean;
    readonly visibility?: VisibilityPort;
  } = {}
) {
  const audio = recordAudioPlayback(createInMemoryAudioPlaybackPort());
  const haptics = createRecordingHaptics();
  const { clock, timers } = createHarnessClock();
  renderWithI18n(() => (
    <ClockProvider
      clock={clock}
      timers={timers}
      visibility={options.visibility}
    >
      <DesignSystemProvider
        audio={audio}
        haptics={haptics}
        reducedMotion={options.reducedMotion}
        fixedLayout={{ width: 1024, height: 768 }}
      >
        <SurfaceStackProvider>{content()}</SurfaceStackProvider>
      </DesignSystemProvider>
    </ClockProvider>
  ));
  flush();
  return { audio, haptics, clock };
}

async function settle(): Promise<void> {
  for (let turn = 0; turn < 5; turn++) await Promise.resolve();
  flush();
}

function sourceBase(source: unknown): string {
  return typeof source === 'string' ? (source.split('#')[0] ?? '') : '';
}

function playerMatching(
  audio: ReturnType<typeof recordAudioPlayback>,
  urls: ReadonlySet<string>
) {
  return audio
    .players()
    .filter((player) => urls.has(sourceBase(audio.getSource(player))))
    .at(-1);
}

const PRIMARY_URLS = new Set(soundUrlsForEvent('ui.press-primary'));
const FORWARD_URLS = new Set(soundUrlsForEvent('ui.forward'));
const PRESS_URLS = new Set(soundUrlsForEvent('ui.press'));
const SUCCESS_URLS = new Set(soundUrlsForEvent('ui.success'));

function NavigationControls(): JSX.Element {
  return (
    <>
      <Controls />
      <TextLink href="/profile" onPress={() => undefined}>
        Profile
      </TextLink>
      <BottomTabBar
        aria-label="Main"
        items={[
          { id: 'home', label: 'Home', icon: HouseIcon, current: true },
          { id: 'find', label: 'Find', icon: SearchIcon, current: false },
        ]}
      />
    </>
  );
}

// regression: navigation-sounds-too-loud
test('links stay softly below primary actions and top-level tabs stay calm and silent', async () => {
  const { audio } = mountDesignSystem(NavigationControls);
  fireEvent.click(screen.getByRole('button', { name: 'press' }));
  await settle();
  fireEvent.click(screen.getByRole('link', { name: 'Profile' }));
  await settle();
  fireEvent.click(screen.getByRole('button', { name: 'Find' }));
  await settle();
  const played = audio.playedSources();
  expect(played).toHaveLength(2);
  expect(PRIMARY_URLS.has(sourceBase(played[0]))).toBe(true);
  expect(FORWARD_URLS.has(sourceBase(played[1]))).toBe(true);
  const primaryVolume = playerMatching(audio, PRIMARY_URLS)?.volume ?? 0;
  expect(playerMatching(audio, FORWARD_URLS)?.volume).toBeLessThan(
    primaryVolume / 2
  );
});

test('non-mutating chrome transitions stay silent and routine presses stay softer than state-mutation outcomes', async () => {
  function ChromeControls(): JSX.Element {
    const cue = useUiCue();
    return (
      <>
        <button type="button" onClick={() => cue('modal-open')}>
          modal
        </button>
        <button type="button" onClick={() => cue('menu-open')}>
          menu
        </button>
        <button type="button" onClick={() => cue('expand')}>
          expand
        </button>
        <button type="button" onClick={() => cue('cancel')}>
          cancel
        </button>
        <button type="button" onClick={() => cue('press')}>
          routine
        </button>
        <button type="button" onClick={() => cue('press-primary')}>
          primary
        </button>
        <button type="button" onClick={() => cue('success')}>
          saved
        </button>
      </>
    );
  }
  const { audio } = mountDesignSystem(ChromeControls);
  for (const name of ['modal', 'menu', 'expand', 'cancel']) {
    fireEvent.click(screen.getByRole('button', { name }));
    await settle();
  }
  expect(audio.playedSources()).toHaveLength(0);
  for (const name of ['routine', 'primary', 'saved']) {
    fireEvent.click(screen.getByRole('button', { name }));
    await settle();
  }
  const routineVolume = playerMatching(audio, PRESS_URLS)?.volume ?? 0;
  const primaryVolume = playerMatching(audio, PRIMARY_URLS)?.volume ?? 0;
  const successVolume = playerMatching(audio, SUCCESS_URLS)?.volume ?? 0;
  expect(routineVolume).toBeLessThan(primaryVolume);
  expect(primaryVolume).toBeLessThan(successVolume);
});

test('two cues of one effect play the weightier sound and leave Solid nothing to report', async () => {
  const reportDiagnostics = observeSolidDiagnostics();
  const { audio } = mountDesignSystem(SavedNotice);
  fireEvent.click(screen.getByRole('button', { name: 'save' }));
  flush();
  await settle();
  reportDiagnostics();
  const played = audio.playedSources().map(sourceBase);
  expect(played.some((url) => SUCCESS_URLS.has(url))).toBe(true);
  expect(played.some((url) => PRESS_URLS.has(url))).toBe(false);
});

describe('DesignSystemProvider cues', () => {
  test('a cue plays the theme sound and fires haptic feedback', async () => {
    const { audio, haptics } = mountDesignSystem();
    fireEvent.click(screen.getByRole('button', { name: 'press' }));
    await settle();
    expect(
      audio.playedSources().some((src) => PRIMARY_URLS.has(sourceBase(src)))
    ).toBe(true);
    expect(haptics.calls).toEqual(['medium']);
  });

  test('reducedMotion attenuates both UI sound playback and haptic feedback', async () => {
    const { audio, haptics } = mountDesignSystem(Controls, {
      reducedMotion: true,
    });
    fireEvent.click(screen.getByRole('button', { name: 'press' }));
    await settle();
    expect(audio.playedSources()).toEqual([]);
    expect(haptics.calls).toEqual([]);
  });

  test('a muted app plays nothing', async () => {
    const { audio } = mountDesignSystem();
    fireEvent.click(screen.getByRole('button', { name: 'mute' }));
    flush();
    const before = audio.playedSources().length;
    fireEvent.click(screen.getByRole('button', { name: 'press' }));
    await settle();
    expect(audio.playedSources()).toHaveLength(before);
  });

  test('a volume of zero plays nothing', async () => {
    const { audio } = mountDesignSystem();
    fireEvent.click(screen.getByRole('button', { name: 'silence' }));
    flush();
    fireEvent.click(screen.getByRole('button', { name: 'press' }));
    await settle();
    expect(audio.playedSources()).toEqual([]);
  });

  test('a chosen volume sets how loud the sound plays', async () => {
    const { audio, clock } = mountDesignSystem();
    fireEvent.click(screen.getByRole('button', { name: 'press' }));
    await settle();
    const loudest = playerMatching(audio, PRIMARY_URLS)?.volume ?? 0;
    fireEvent.click(screen.getByRole('button', { name: 'quieter' }));
    flush();
    clock.advance(1000);
    fireEvent.click(screen.getByRole('button', { name: 'press' }));
    await settle();
    const quieter = playerMatching(audio, PRIMARY_URLS)?.volume ?? 0;
    expect(loudest).toBeGreaterThan(0);
    expect(quieter).toBeCloseTo(loudest * perceptualVolumeGain(0.4), 5);
  });
});

async function assertSynchronizedControls(): Promise<void> {
  function PairedControls(): JSX.Element {
    const action = usePreferenceTasks();
    return (
      <>
        <MenuSection title="Preferences" description="On this device">
          <SoundPreferenceRows />
        </MenuSection>
        <Options scope="entry" actions={action()} name="Sound menu" />
      </>
    );
  }
  mountDesignSystem(PairedControls);
  const toggle = screen.getByRole('switch', { name: 'Sound' });
  expect(toggle.getAttribute('aria-checked')).toBe('true');
  expect(await screen.findByRole('slider', { name: 'Volume' })).toBeTruthy();
  expect(screen.getByRole('switch', { name: 'Interface sounds' })).toBeTruthy();
  expect(screen.getByRole('switch', { name: 'Gameplay effects' })).toBeTruthy();
  expect(screen.getByRole('switch', { name: 'Companion voice' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Sound menu' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Mute sound' }));
  flush();
  expect(toggle.getAttribute('aria-checked')).toBe('false');
  expect(screen.queryByRole('slider', { name: 'Volume' })).toBeNull();
}

function assertMusicSwitchFollowsMute(): void {
  function MusicControls(): JSX.Element {
    return (
      <MenuSection title="Preferences" description="On this device">
        <SoundPreferenceRows />
      </MenuSection>
    );
  }
  mountDesignSystem(MusicControls);
  const musicSwitch = screen.getByRole('switch', { name: 'Game music' });
  expect(musicSwitch.getAttribute('aria-checked')).toBe('true');
  fireEvent.click(musicSwitch);
  flush();
  expect(musicSwitch.getAttribute('aria-checked')).toBe('false');
  const effects = screen.getByRole('switch', { name: 'Sound' });
  fireEvent.click(effects);
  flush();
  expect(screen.queryByRole('switch', { name: 'Game music' })).toBeNull();
  fireEvent.click(effects);
  flush();
  expect(
    screen
      .getByRole('switch', { name: 'Game music' })
      .getAttribute('aria-checked')
  ).toBe('false');
}

describe('DesignSystemProvider controls', () => {
  test('SoundPreferenceRows and usePreferenceTasks stay synchronized', async () => {
    await assertSynchronizedControls();
  });

  test('preference titles and captions activate the same described switch', () => {
    mountDesignSystem(() => (
      <MenuSection title="Preferences">
        <SoundPreferenceRows />
        <HapticsPreferenceRow />
      </MenuSection>
    ));
    for (const title of ['Game music', 'Haptic feedback']) {
      const toggle = screen.getByRole('switch', { name: title });
      const caption = document.getElementById(
        toggle.getAttribute('aria-describedby') ?? ''
      );
      if (!caption) throw new Error(`Missing description for ${title}`);
      const original = toggle.getAttribute('aria-checked');
      fireEvent.click(screen.getByText(title));
      flush();
      expect(toggle.getAttribute('aria-checked')).not.toBe(original);
      fireEvent.click(caption);
      flush();
      expect(toggle.getAttribute('aria-checked')).toBe(original);
    }
  });

  test('Game music switch keeps its choice and follows the Sound switch', () => {
    assertMusicSwitchFollowsMute();
  });

  test('Volume value uses a fixed-width tabular reserve grid and swaps text nodes on change', () => {
    function VolumeControls(): JSX.Element {
      return (
        <MenuSection title="Preferences" description="On this device">
          <SoundPreferenceRows />
        </MenuSection>
      );
    }
    mountDesignSystem(VolumeControls);
    const initialText = screen.getByText('100%');
    const slot = initialText.parentElement;
    const grid = slot?.parentElement;
    expect(grid?.classList.contains('inline-grid')).toBe(true);
    expect(grid?.classList.contains('text-right')).toBe(true);
    expect(grid?.classList.contains('tabular-nums')).toBe(true);
    expect(
      grid?.querySelector('.controlReserve')?.getAttribute('data-reserve')
    ).toBe('100%');

    const slider = screen.getByRole('slider', { name: 'Volume' });
    fireEvent.input(slider, { target: { value: '70' } });
    flush();

    const updatedText = screen.getByText('70%');
    expect(updatedText.parentElement).toBe(slot);
    expect(updatedText).not.toBe(initialText);
  });
});

describe('Device feedback availability', () => {
  test('hidden controls and child gameplay stay quiet until a new foreground gesture', async () => {
    let visible = false;
    const listeners = new Set<() => void>();
    const visibility: VisibilityPort = {
      isVisible: () => visible,
      subscribe: (notify) => {
        listeners.add(notify);
        return () => listeners.delete(notify);
      },
    };
    function Actions() {
      const child = useOptionalHaptics();
      return (
        <>
          <Button title="Act" onClick={() => undefined} />
          <button type="button" onClick={child.heavy}>
            Move
          </button>
        </>
      );
    }
    const { haptics, audio, clock } = mountDesignSystem(Actions, {
      visibility,
    });
    const gesture = async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Act' }));
      await settle();
      fireEvent.click(screen.getByRole('button', { name: 'Move' }));
    };
    await gesture();
    visible = true;
    for (const notify of listeners) notify();
    await settle();
    expect(haptics.calls).toEqual([]);
    expect(audio.playedSources()).toEqual([]);
    clock.advance(400);
    await gesture();
    expect(haptics.calls).toEqual(['medium', 'heavy']);
    expect(audio.playedSources()).toHaveLength(1);
  });

  test('the app can deliver a button pulse with no audio device', async () => {
    const { clock, timers } = createHarnessClock();
    const haptics = createRecordingHaptics();
    renderWithI18n(() => (
      <ClockProvider clock={clock} timers={timers}>
        <DeviceFeedback opening={() => false} haptics={haptics}>
          <Button title="Act" onClick={() => undefined} />
        </DeviceFeedback>
      </ClockProvider>
    ));
    flush();
    await import('../src/device-feedback-runtime');
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Act' }));
    await settle();
    expect(haptics.calls).toEqual(['medium']);
  });
});

describe('DesignSystemProvider haptics controls', () => {
  test('HapticsPreferenceRow and usePreferenceTasks stay synchronized and gate UI and child haptics', async () => {
    function PairedHapticsControls(): JSX.Element {
      const action = usePreferenceTasks();
      const cue = useUiCue();
      const childHaptics = useOptionalHaptics();
      const pref = useHapticsControlState();
      return (
        <>
          <MenuSection title="Preferences" description="On this device">
            <HapticsPreferenceRow />
          </MenuSection>
          <Options scope="entry" actions={action()} name="Device menu" />
          <button type="button" onClick={() => cue('press-primary')}>
            trigger ui
          </button>
          <button type="button" onClick={() => childHaptics.heavy()}>
            trigger child
          </button>
          <button
            type="button"
            onClick={() => pref.setEnabled((prev) => !prev)}
          >
            flip haptics
          </button>
        </>
      );
    }
    const { haptics, clock } = mountDesignSystem(PairedHapticsControls);
    const toggle = screen.getByRole('switch', { name: 'Haptic feedback' });
    expect(toggle.getAttribute('aria-checked')).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: 'trigger ui' }));
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'trigger child' }));
    expect(haptics.calls).toEqual(['medium', 'heavy']);

    fireEvent.click(screen.getByRole('button', { name: 'Device menu' }));
    fireEvent.click(
      screen.getByRole('menuitem', { name: 'Turn off haptic feedback' })
    );
    flush();
    expect(toggle.getAttribute('aria-checked')).toBe('false');

    clock.advance(400);
    fireEvent.click(screen.getByRole('button', { name: 'trigger ui' }));
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'trigger child' }));
    expect(haptics.calls).toEqual(['medium', 'heavy']);

    fireEvent.click(screen.getByRole('button', { name: 'flip haptics' }));
    flush();
    expect(toggle.getAttribute('aria-checked')).toBe('true');
  });
});
