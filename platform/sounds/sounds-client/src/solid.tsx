import { createSteadyEffect } from '@platform/clock-client/steady';
import { createSubscriptionSignal } from '@platform/solid-context-client/subscription-signal';
import { recordAudioFailure } from '@platform/sounds-shared/audio-failure';
import type {
  PlayableAudioPlayer,
  PlayFromStartHandle,
} from '@platform/sounds-shared/play-from-start';
import { createPlayFromStart } from '@platform/sounds-shared/play-from-start';
import type {
  AudioPlayerHandle,
  AudioPlayerStatus,
} from '@platform/sounds-shared/ports';
import type {
  PlaySoundOptions,
  SoundEngine,
} from '@platform/sounds-shared/sound-engine';
import { createSoundEngine } from '@platform/sounds-shared/sound-engine';
import type { SoundThemeId } from '@platform/sounds-shared/sound-presets';
import {
  type FeedbackEventId,
  type SoundId,
  sounds,
} from '@platform/sounds-shared/sounds.generated';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createMemo,
  onCleanup,
  type ParentProps,
  untrack,
} from 'solid-js';
import {
  AudioPlaybackProvider,
  type AudioPlaybackProviderProps,
  readPersistedSoundsOn,
  SoundEngineContext,
  type SoundsPreference,
  SoundsPreferenceProvider,
  useAudioPlaybackPort,
  useOptionalAudioPlaybackPort,
  useOptionalSoundEngine,
  useOptionalSoundsPreference,
  useSoundsPreference,
} from './contexts';

export {
  AudioPlaybackProvider,
  type AudioPlaybackProviderProps,
  readPersistedSoundsOn,
  type SoundsPreference,
  SoundsPreferenceProvider,
  useAudioPlaybackPort,
  useOptionalAudioPlaybackPort,
  useOptionalSoundEngine,
  useOptionalSoundsPreference,
  useSoundsPreference,
};

export function createAudioPlayer(source?: unknown): AudioPlayerHandle {
  const port = useAudioPlaybackPort();
  const player = port.createPlayer(source);
  onCleanup(() => {
    try {
      player.remove();
    } catch (error) {
      recordAudioFailure('remove player', error);
    }
  });
  return player;
}

export function createAudioPlayerStatus(
  player: AudioPlayerHandle
): Accessor<AudioPlayerStatus> {
  const port = useAudioPlaybackPort();
  return createSubscriptionSignal({
    getSnapshot: () => port.getStatus(player),
    subscribe: (listener) => port.subscribeStatus(player, () => listener()),
  });
}

async function warmPlayer(player: PlayableAudioPlayer): Promise<void> {
  try {
    await player.seekTo(0);
    player.pause?.();
  } catch (error) {
    recordAudioFailure('warm player', error);
  }
}

export function warmAudioPlayers(
  players: readonly PlayableAudioPlayer[],
  handles: readonly PlayFromStartHandle[]
): void {
  const state = { cancelled: false };
  void (async () => {
    for (const player of players) {
      if (state.cancelled) return;
      await warmPlayer(player);
    }
  })();
  onCleanup(() => {
    state.cancelled = true;
    for (const handle of handles) handle.cancel();
  });
}

function ownPlayerKeys<K extends string>(
  players: Readonly<Record<K, PlayableAudioPlayer>>
): readonly K[] {
  return Object.keys(players).filter((key): key is K => key in players);
}

function hasHandleForEveryKey<K extends string>(
  handles: Readonly<Record<string, PlayFromStartHandle>>,
  keys: readonly K[]
): handles is Readonly<Record<K, PlayFromStartHandle>> {
  return keys.every((key) => key in handles);
}

export function createPlayFromStartHandles<K extends string>(
  players: Readonly<Record<K, PlayableAudioPlayer>>
): Readonly<Record<K, PlayFromStartHandle>> {
  const keys = ownPlayerKeys(players);
  const handles: Readonly<Record<string, PlayFromStartHandle>> =
    Object.fromEntries(
      keys.map((key) => [key, createPlayFromStart(() => players[key])] as const)
    );
  if (!hasHandleForEveryKey(handles, keys)) {
    throw new Error(
      'createPlayFromStartHandles: missing a handle for a player'
    );
  }
  return handles;
}

export function SoundEngineProvider(
  props: ParentProps<{
    readonly reducedMotion?: Accessor<boolean> | undefined;
    readonly theme?: Accessor<SoundThemeId | undefined> | undefined;
    readonly foreground?: Accessor<boolean> | undefined;
    readonly now?: (() => number) | undefined;
  }>
): JSX.Element {
  const prefs = useSoundsPreference();
  const audio = useAudioPlaybackPort();
  const engine = createMemo<SoundEngine>(() => {
    const built = createSoundEngine({
      muted: prefs.muted,
      interfaceMuted: prefs.interfaceMuted,
      effectsMuted: prefs.effectsMuted,
      musicMuted: prefs.musicMuted,
      masterVolume: prefs.masterVolume,
      interfaceVolume: prefs.interfaceVolume,
      effectsVolume: prefs.effectsVolume,
      ambienceVolume: prefs.ambienceVolume,
      theme: props.theme,
      reducedMotion: props.reducedMotion,
      foreground: props.foreground,
      now: props.now,
      audio,
    });
    onCleanup(() => built.dispose());
    return built;
  });
  createSteadyEffect(
    () => ({
      current: engine(),
      muted: prefs.muted(),
      interfaceMuted: prefs.interfaceMuted(),
      effectsMuted: prefs.effectsMuted(),
      interfaceVolume: prefs.interfaceVolume(),
      effectsVolume: prefs.effectsVolume(),
      musicMuted: prefs.musicMuted(),
      volume: prefs.masterVolume(),
      ambienceVolume: prefs.ambienceVolume(),
      reducedMotion: props.reducedMotion?.() === true,
      foreground: props.foreground?.() !== false,
    }),
    ({ current, foreground }) =>
      untrack(() => {
        current.setForeground(foreground);
        current.syncEffects();
        current.syncMusic();
      })
  );
  return (
    <SoundEngineContext.Provider value={engine}>
      {props.children}
    </SoundEngineContext.Provider>
  );
}

export type SoundEngineApi = {
  readonly play: (id: SoundId, options?: PlaySoundOptions) => void;
  readonly playEvent: (
    event: FeedbackEventId,
    options?: PlaySoundOptions
  ) => void;
  readonly sounds: typeof sounds;
};

export function useSoundEngine(): SoundEngineApi {
  const engine = SoundEngineContext.use();
  return {
    play: (id, options) => engine().play(id, options),
    playEvent: (event, options) => {
      engine().playEvent(event, options);
    },
    sounds,
  };
}

export function useSound(id: SoundId): {
  readonly play: (options?: PlaySoundOptions) => void;
} {
  const { play } = useSoundEngine();
  return { play: (options) => play(id, options) };
}
