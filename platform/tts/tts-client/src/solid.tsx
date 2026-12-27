import { deferredModule } from '@platform/async-shared/deferred';
import { useOptionalTimers } from '@platform/clock-client/solid';
import type { Timers } from '@platform/clock-shared/types';
import {
  useHttpClient,
  useOptionalOriginAvailability,
} from '@platform/http-context-client/solid';
import { useObjectStore } from '@platform/object-store-client/solid';
import type { ObjectStore } from '@platform/object-store-shared/interface';
import { defineContext } from '@platform/solid-context-client/define-context';
import {
  useAudioPlaybackPort,
  useOptionalSoundEngine,
  useOptionalSoundsPreference,
} from '@platform/sounds-client/contexts';
import type { AudioPlaybackPort } from '@platform/sounds-shared/ports';
import { SONIC_SPEECH } from '@platform/sounds-shared/sonic-identity';
import { perceptualVolumeGain } from '@platform/sounds-shared/volume-curve';
import { normalizeTextForTts } from '@platform/tts-shared/normalize-text-for-tts';
import type {
  TtsAudioFormat,
  TtsSynthesizeResponse,
} from '@platform/tts-shared/tts-types';
import type { Voice } from '@platform/tts-shared/tts-voice';
import { DEFAULT_TTS_VOICE } from '@platform/tts-shared/tts-voice';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
  type ParentProps,
  untrack,
} from 'solid-js';
import {
  type CompanionDownload,
  type CompanionGates,
  createCompanionDownload,
} from './companion-download';
import type { playSynthesized } from './play-synthesized';
import type { TtsClient } from './tts-client';
import type {
  TtsPlayerController,
  TtsPlayerSnapshot,
} from './tts-player-controller';

type FetchFn = (
  input: RequestInfo | URL,
  init?: RequestInit
) => Promise<Response>;

const IDLE_SNAPSHOT: TtsPlayerSnapshot = {
  isPlaying: false,
  currentUrl: null,
  durationMs: null,
};

type TtsRuntime = Pick<
  TtsClient,
  'localRecordings' | 'preloadRecording' | 'savedRecordings'
> & {
  readonly loadRecording: (args: TtsArgs) => Promise<TtsSynthesizeResponse>;
  readonly readEnvelope: (hash: string) => Promise<readonly number[] | null>;
  readonly player: TtsPlayerController;
  readonly runPlay: typeof playSynthesized;
  readonly dispose: () => void;
};

type LazyTtsOptions = {
  readonly apiUrl: string;
  readonly objectStore: ObjectStore;
  readonly timers: Timers | undefined;
  readonly fetch: FetchFn;
  readonly audio: AudioPlaybackPort;
  readonly volume: () => number;
  readonly initialProgress?: CompanionDownload | null | undefined;
  readonly gates: CompanionGates;
  readonly setSnapshot: (snapshot: TtsPlayerSnapshot) => void;
  readonly setCurrentText: (text: string) => void;
  readonly setEnvelope: (envelope: readonly number[] | null) => void;
};

const TTS_CLIENT = deferredModule(() => import('./tts-client'));
const TTS_PLAYER = deferredModule(() => import('./tts-player-controller'));
const PLAY_SYNTHESIZED = deferredModule(() => import('./play-synthesized'));

async function buildTtsRuntime(options: {
  readonly apiUrl: string;
  readonly objectStore: ObjectStore;
  readonly timers: Timers | undefined;
  readonly fetch: FetchFn;
  readonly audio: AudioPlaybackPort;
  readonly volume: () => number;
}): Promise<TtsRuntime> {
  const [clientMod, playerMod, playMod] = await Promise.all([
    TTS_CLIENT.load(),
    TTS_PLAYER.load(),
    PLAY_SYNTHESIZED.load(),
  ]);
  const client = new clientMod.TtsClient({
    apiUrl: options.apiUrl,
    objectStore: options.objectStore,
    timers: options.timers,
    fetch: options.fetch,
  });
  const player = playerMod.createTtsPlayerController({
    audio: options.audio,
    volume: options.volume,
  });
  return {
    localRecordings: (signal) => client.localRecordings(signal),
    savedRecordings: (...args) => client.savedRecordings(...args),
    preloadRecording: (args) => client.preloadRecording(args),
    loadRecording: (args) => client.loadRecording(args),
    readEnvelope: (hash) => client.readEnvelope(hash),
    player,
    runPlay: playMod.playSynthesized,
    dispose: () => {
      player.dispose();
      client.dispose();
    },
  };
}

function createRuntimeLoader(options: LazyTtsOptions) {
  let runtime: TtsRuntime | null = null;
  let pending: Promise<TtsRuntime> | null = null;
  let unsubscribe: (() => void) | null = null;
  let disposed = false;

  const loadRuntime = (): Promise<TtsRuntime> => {
    if (runtime !== null) return Promise.resolve(runtime);
    pending ??= buildTtsRuntime(options).then(
      (built) => {
        if (disposed) {
          pending = null;
          built.dispose();
          throw new Error('TtsProvider disposed');
        }
        unsubscribe = built.player.subscribe(() => {
          options.setSnapshot(built.player.getSnapshot());
        });
        options.setSnapshot(built.player.getSnapshot());
        runtime = built;
        return built;
      },
      (error: unknown) => {
        pending = null;
        throw error;
      }
    );
    return pending;
  };

  return {
    load: loadRuntime,
    playing: () => runtime?.player.getSnapshot().isPlaying,
    syncVolume: () => runtime?.player.syncVolume(),
    stop: () => runtime?.player.stop(),
    dispose: () => {
      disposed = true;
      unsubscribe?.();
      unsubscribe = null;
      runtime?.dispose();
      runtime = null;
      pending = null;
    },
  };
}

function createLazyTtsController(options: LazyTtsOptions) {
  const [progress, report] = createSignal<CompanionDownload | null>(
    options.initialProgress ?? null
  );
  let preloadOnly = false;
  let active: AbortSignal | undefined;
  const runtime = createRuntimeLoader(options);
  const download = createCompanionDownload(runtime.load, report, options.gates);
  return {
    progress,
    hasRecording: (text: string) =>
      download.ready.has(normalizeTextForTts(text)),
    warm: (online: boolean) => {
      preloadOnly = true;
      void download.refresh(online);
    },
    loadRecording: (args: TtsArgs): Promise<TtsSynthesizeResponse> =>
      runtime.load().then((rt) => rt.loadRecording(args)),
    play: async (args: TtsArgs): Promise<void> => {
      const normalized = normalizeTextForTts(args.text);
      let ready = download.ready.get(normalized);
      if (preloadOnly && !ready) {
        ready = await download.find(normalized, args.signal);
        if (!ready || args.signal.aborted) return;
      }
      if (preloadOnly && runtime.playing()) return;
      active = args.signal;
      const rt = await runtime.load();
      if (active !== args.signal || args.signal.aborted) return;
      await rt.runPlay(args, ready ?? rt.loadRecording, async (result) => {
        if (active !== args.signal) return;
        options.setCurrentText(args.text);
        options.setEnvelope(null);
        void rt
          .readEnvelope(result.hash)
          .then((env) => {
            if (active === args.signal) options.setEnvelope(env);
          })
          .catch(() => undefined);
        await rt.player.play(result.url);
        await rt.player.settledStart();
      });
    },
    stop: (owner?: AbortSignal): void => {
      if (owner && owner !== active) return;
      active = undefined;
      options.setEnvelope(null);
      runtime.stop();
    },
    syncVolume: (): void => {
      runtime.syncVolume();
    },
    dispose: (): void => {
      active = undefined;
      options.setEnvelope(null);
      runtime.dispose();
      download.dispose();
    },
  };
}

type TtsArgs = {
  readonly text: string;
  readonly voice: Voice;
  readonly format: TtsAudioFormat;
  readonly signal: AbortSignal;
};

type TtsCurrent = { readonly text: string; readonly url: string };

export type TtsApi = {
  readonly hasRecording: (text: string) => boolean;
  readonly progress: Accessor<CompanionDownload | null>;
  readonly repair: () => void;
  readonly loadRecording: (args: TtsArgs) => Promise<TtsSynthesizeResponse>;
  readonly play: (args: TtsArgs) => Promise<void>;
  readonly stop: (owner?: AbortSignal) => void;
  readonly isPlaying: Accessor<boolean>;
  readonly current: Accessor<TtsCurrent | null>;
  readonly durationMs: Accessor<number | null>;
  readonly envelope: Accessor<readonly number[] | null>;
};

const TtsContext = defineContext<TtsApi>('Tts');

export type TtsProviderProps = ParentProps<{
  /** Origin of the API Worker, e.g. `https://api.example.com`. */
  readonly apiUrl: string;
  /**
   * Preload every cue and skip playback if the recording is not ready. The
   * voice library is large, so it is fetched once this calls `start`.
   */
  readonly preloadCompanionAfter?: (start: () => void) => void;
  /** Check which cues are saved once this calls `start`. Defaults to at once. */
  readonly checkCompanionAfter?: (start: () => void) => void;
  /** Optional transport for static recordings. */
  readonly fetch?: FetchFn;
}>;

function computeSpeechVolume(
  soundsPref: ReturnType<typeof useOptionalSoundsPreference>
): number {
  if (soundsPref?.muted() === true || soundsPref?.speechMuted() === true) {
    return 0;
  }
  return (
    SONIC_SPEECH.playbackGain *
    perceptualVolumeGain(soundsPref?.masterVolume() ?? 1) *
    perceptualVolumeGain(soundsPref?.speechVolume() ?? 1)
  );
}

function whenStarted(
  after: ((start: () => void) => void) | undefined
): () => Promise<void> {
  const started = new Promise<void>((resolve) => {
    if (after === undefined) resolve();
    else after(() => resolve());
  });
  return () => started;
}

function setupCompanionPreload(
  controller: ReturnType<typeof createLazyTtsController>,
  online: () => boolean,
  origin: ReturnType<typeof useOptionalOriginAvailability>
): void {
  let available = online();
  controller.warm(available);
  if (origin) {
    onCleanup(
      origin.subscribe(() => {
        if (available === online()) return;
        available = online();
        controller.warm(available);
      })
    );
  }
}

function wireTtsEffects(args: {
  readonly controller: ReturnType<typeof createLazyTtsController>;
  readonly speechVolume: () => number;
  readonly snapshot: Accessor<TtsPlayerSnapshot>;
  readonly soundEngine: ReturnType<typeof useOptionalSoundEngine>;
}): void {
  createEffect(args.speechVolume, (vol) => {
    untrack(() => {
      if (vol <= 0) args.controller.stop();
      args.controller.syncVolume();
    });
  });
  createEffect(
    () => args.snapshot().isPlaying,
    (speaking) => {
      untrack(() => args.soundEngine?.().setSpeechActive(speaking));
    }
  );
  onCleanup(() => {
    args.soundEngine?.().setSpeechActive(false);
    args.controller.dispose();
  });
}

/**
 * Mounts the TTS context. Wrap once near the app root; children use
 * {@link useTts}. Voice and format are per-call so each component owns its
 * own `Voice` choice.
 */
export function TtsProvider(props: TtsProviderProps): JSX.Element {
  const objectStore = useObjectStore();
  const timers = useOptionalTimers();
  const http = useHttpClient();
  const audio = useAudioPlaybackPort();
  const soundsPref = useOptionalSoundsPreference();
  const soundEngine = useOptionalSoundEngine();
  const speechVolume = () => computeSpeechVolume(soundsPref);
  const [snapshot, setSnapshot] =
    createSignal<TtsPlayerSnapshot>(IDLE_SNAPSHOT);
  const [currentText, setCurrentText] = createSignal<string | null>(null);
  const [envelope, setEnvelope] = createSignal<readonly number[] | null>(null);
  const preloads = untrack(() => props.preloadCompanionAfter !== undefined);
  const gates = {
    started: whenStarted(untrack(() => props.checkCompanionAfter)),
    opened: whenStarted(untrack(() => props.preloadCompanionAfter)),
  };
  const controller = untrack(() =>
    createLazyTtsController({
      apiUrl: props.apiUrl,
      objectStore,
      timers,
      fetch: props.fetch ?? http.fetch.bind(http),
      audio,
      volume: () => untrack(speechVolume),
      gates,
      initialProgress: preloads ? { saved: 0, total: 0, busy: true } : null,
      setSnapshot,
      setCurrentText,
      setEnvelope,
    })
  );
  wireTtsEffects({ controller, speechVolume, snapshot, soundEngine });
  const origin = useOptionalOriginAvailability();
  const online = () => !origin || origin.getSnapshot().phase === 'available';
  if (preloads) {
    setupCompanionPreload(controller, online, origin);
  }
  const current = createMemo<TtsCurrent | null>(() => {
    const url = snapshot().currentUrl;
    const text = currentText();
    return url !== null && text !== null ? { text, url } : null;
  });
  const api: TtsApi = {
    hasRecording: controller.hasRecording,
    progress: controller.progress,
    repair: () => controller.warm(online()),
    loadRecording: controller.loadRecording,
    play: controller.play,
    stop: controller.stop,
    isPlaying: () => snapshot().isPlaying,
    current,
    durationMs: () => snapshot().durationMs,
    envelope: () => (snapshot().isPlaying ? envelope() : null),
  };
  return (
    <TtsContext.Provider value={api}>{props.children}</TtsContext.Provider>
  );
}

export function useOptionalTts() {
  return TtsContext.useOptional();
}

export function useTts(): TtsApi {
  return TtsContext.use();
}

export type SpeakArgs = {
  readonly text: string;
  readonly contextKey?: string | undefined;
  readonly voice?: Voice;
  readonly format?: TtsAudioFormat;
  readonly enabled?: boolean;
};

export type SpeakResult = {
  readonly isLoading: Accessor<boolean>;
  readonly isSpeaking: Accessor<boolean>;
  readonly durationMs: Accessor<number | null>;
  readonly envelope: Accessor<readonly number[] | null>;
};

function triggerSpeak(args: {
  readonly tts: TtsApi;
  readonly text: string;
  readonly spoken: SpeakArgs;
  readonly setIsLoading: (loading: boolean) => void;
}): () => void {
  const controller = new AbortController();
  void args.tts
    .play({
      text: args.text,
      voice: args.spoken.voice ?? DEFAULT_TTS_VOICE,
      format: args.spoken.format ?? 'mp3',
      signal: controller.signal,
    })
    .then(() => {
      if (controller.signal.aborted || args.tts.isPlaying()) return;
      args.setIsLoading(false);
    })
    .catch(() => {
      if (controller.signal.aborted) return;
      args.setIsLoading(false);
    });
  return () => {
    controller.abort();
    args.tts.stop(controller.signal);
  };
}

export function createSpeak(args: Accessor<SpeakArgs>): SpeakResult {
  const tts = useTts();
  const text = createMemo(() => args().text);
  const enabled = createMemo(() => args().enabled ?? true);
  const contextKey = createMemo(() => args().contextKey ?? '');
  const [isLoading, setIsLoading] = createSignal(false);
  const [durationMs, setDurationMs] = createSignal<number | null>(null);
  let lastSpoken: string | null = null;

  createEffect(
    () => [text(), enabled(), contextKey()] as const,
    ([value, speaks, key]) => {
      if (!speaks || value.trim().length === 0) {
        lastSpoken = null;
        setIsLoading(false);
        setDurationMs(null);
        return undefined;
      }
      const utteranceKey = `${key}\u0000${value}`;
      if (lastSpoken === utteranceKey) return undefined;
      lastSpoken = utteranceKey;
      setIsLoading(true);
      setDurationMs(null);
      return triggerSpeak({
        tts,
        text: value,
        spoken: untrack(args),
        setIsLoading,
      });
    }
  );

  const isSpeaking = createMemo(
    () => tts.current()?.text === text() && tts.isPlaying()
  );

  createEffect(
    () =>
      isSpeaking() && isLoading() ? { durationMs: tts.durationMs() } : null,
    (leadingEdge) => {
      if (leadingEdge === null) return;
      setIsLoading(false);
      setDurationMs(leadingEdge.durationMs);
    }
  );

  return {
    isLoading,
    isSpeaking,
    durationMs,
    envelope: () => (isSpeaking() ? tts.envelope() : null),
  };
}
