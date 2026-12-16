// @io-wall-ok platform

import type {
  AudioPlaybackPort,
  AudioPlayerHandle,
  AudioPlayerStatus,
} from './ports';
import type {
  AudioBufferLike,
  AudioContextLike,
  BufferAudioEngine,
  PlayerBackend,
  PlayerBackendEvents,
} from './web-audio-buffer-backend';
import { createBufferBackend } from './web-audio-buffer-backend';

const MAX_DECODED_BUFFERS = 64;

type StatusListener = (status: AudioPlayerStatus) => void;

type WebPlayer = AudioPlayerHandle & {
  readonly __status: () => AudioPlayerStatus;
  readonly __listeners: Set<StatusListener>;
};

export function resolveWebAudioSource(source: unknown): string | null {
  if (typeof source === 'string') return source;
  if (source instanceof URL) return source.href;
  if (
    source !== null &&
    typeof source === 'object' &&
    'uri' in source &&
    typeof source.uri === 'string'
  ) {
    return source.uri;
  }
  return null;
}

function isOwnClip(url: string): boolean {
  return /^(blob:|data:)/i.test(url);
}

const STATUS_EVENTS = [
  'loadedmetadata',
  'canplay',
  'play',
  'playing',
  'pause',
  'timeupdate',
  'seeked',
  'durationchange',
  'emptied',
] as const;

type ElementBackend = PlayerBackend & {
  replace(url: string | null): void;
};

function createEffectChannel(maxVoices = 1) {
  const limit = Math.max(1, Math.floor(maxVoices));
  const active: PlayerBackend[] = [];
  const release = (player: PlayerBackend): void => {
    const index = active.indexOf(player);
    if (index >= 0) active.splice(index, 1);
  };
  return {
    play(next: PlayerBackend): void | Promise<void> {
      const existingIndex = active.indexOf(next);
      if (existingIndex >= 0) active.splice(existingIndex, 1);
      const excess = active.length - limit + 1;
      for (let i = 0; i < excess; i += 1) {
        const evicted = active.shift();
        evicted?.pause();
      }
      active.push(next);
      try {
        const playing = next.play();
        if (playing instanceof Promise) {
          return playing.catch((error: unknown) => {
            release(next);
            throw error;
          });
        }
        return playing;
      } catch (error) {
        release(next);
        throw error;
      }
    },
    release,
  };
}

function createElementBackend(
  url: string | null,
  volume: number,
  events: PlayerBackendEvents,
  loop: boolean
): ElementBackend {
  const el = new Audio();
  el.preload = 'auto';
  el.volume = volume;
  el.loop = loop;
  if (url !== null) el.src = url;
  for (const event of STATUS_EVENTS) {
    el.addEventListener(event, events.changed);
  }
  el.addEventListener('ended', events.ended);
  if (events.failed !== undefined) {
    el.addEventListener('error', events.failed);
  }
  return {
    play: () => el.play(),
    pause: () => el.pause(),
    seekTo(seconds) {
      el.currentTime = seconds;
    },
    setVolume(value) {
      el.volume = value;
    },
    status: () => ({
      playing: !el.paused && !el.ended,
      isLoaded: el.readyState >= HTMLMediaElement.HAVE_METADATA,
      duration: Number.isFinite(el.duration) ? el.duration : 0,
      currentTime: el.currentTime,
    }),
    replace(next) {
      if (next === null) el.removeAttribute('src');
      else el.src = next;
      el.load();
    },
    dispose() {
      for (const event of STATUS_EVENTS) {
        el.removeEventListener(event, events.changed);
      }
      el.removeEventListener('ended', events.ended);
      if (events.failed !== undefined) {
        el.removeEventListener('error', events.failed);
      }
      el.pause();
      el.removeAttribute('src');
      el.load();
    },
  };
}

type WebPlayerState = {
  readonly listeners: Set<StatusListener>;
  readonly loop: boolean;
  didJustFinish: boolean;
  volumeLevel: number;
  element: ElementBackend | null;
};

type EffectChannel = ReturnType<typeof createEffectChannel>;

function createStatusEmitter(
  state: WebPlayerState,
  backend: () => PlayerBackend,
  onInactive: () => void
): {
  readonly status: () => AudioPlayerStatus;
  readonly emit: () => void;
  readonly events: PlayerBackendEvents;
} {
  const status = (): AudioPlayerStatus => ({
    ...backend().status(),
    didJustFinish: state.didJustFinish,
  });
  const emit = (): void => {
    const current = status();
    for (const listener of [...state.listeners]) listener(current);
  };
  const events: PlayerBackendEvents = {
    changed: emit,
    ended() {
      if (!state.loop) onInactive();
      state.didJustFinish = true;
      emit();
      state.didJustFinish = false;
    },
    failed: onInactive,
  };
  return { status, emit, events };
}

function openWebBackend(
  state: WebPlayerState,
  engine: () => BufferAudioEngine | null,
  events: PlayerBackendEvents,
  next: unknown
): PlayerBackend {
  const url = resolveWebAudioSource(next);
  const buffers = url === null || isOwnClip(url) ? null : engine();
  if (url !== null && buffers !== null) {
    state.element = null;
    return createBufferBackend({
      engine: buffers,
      url,
      volume: state.volumeLevel,
      events,
      loop: state.loop,
    });
  }
  if (state.element === null) {
    state.element = createElementBackend(
      url,
      state.volumeLevel,
      events,
      state.loop
    );
  } else state.element.replace(url);
  return state.element;
}

function createWebPlayer(
  engine: () => BufferAudioEngine | null,
  source: unknown,
  effects: EffectChannel | undefined,
  loop: boolean
): WebPlayer {
  const state: WebPlayerState = {
    listeners: new Set<StatusListener>(),
    loop,
    didJustFinish: false,
    volumeLevel: 1,
    element: null,
  };
  const { status, emit, events } = createStatusEmitter(
    state,
    () => backend,
    () => effects?.release(backend)
  );
  let backend = openWebBackend(state, engine, events, source);

  return {
    get volume() {
      return state.volumeLevel;
    },
    set volume(value: number) {
      state.volumeLevel = Math.min(1, Math.max(0, value));
      backend.setVolume(state.volumeLevel);
    },
    play() {
      state.didJustFinish = false;
      return effects === undefined ? backend.play() : effects.play(backend);
    },
    pause() {
      effects?.release(backend);
      backend.pause();
    },
    seekTo(seconds: number) {
      backend.seekTo(seconds);
      return Promise.resolve();
    },
    replace(next: unknown) {
      state.didJustFinish = false;
      const previous = backend;
      effects?.release(previous);
      backend = openWebBackend(state, engine, events, next);
      if (previous === backend) return;
      previous.dispose();
      emit();
    },
    remove() {
      effects?.release(backend);
      backend.dispose();
      state.listeners.clear();
    },
    __status: status,
    __listeners: state.listeners,
  };
}

const AUDIO_CONTEXT_METHODS = [
  'resume',
  'createBufferSource',
  'createGain',
  'decodeAudioData',
] as const;

function hasMethods(value: object, names: readonly string[]): boolean {
  return names.every(
    (name) => name in value && typeof Reflect.get(value, name) === 'function'
  );
}

function isAudioContextLike(value: unknown): value is AudioContextLike {
  if (typeof value !== 'object' || value === null) return false;
  return (
    'state' in value &&
    'currentTime' in value &&
    'destination' in value &&
    hasMethods(value, AUDIO_CONTEXT_METHODS)
  );
}

function createPageContext(): AudioContextLike | null {
  const scope: {
    readonly AudioContext?: unknown;
    readonly webkitAudioContext?: unknown;
  } = globalThis;
  const Ctor = scope.AudioContext ?? scope.webkitAudioContext;
  if (typeof Ctor !== 'function') return null;
  const instance: unknown = Reflect.construct(Ctor, []);
  return isAudioContextLike(instance) ? instance : null;
}

export type WebAudioPlaybackOptions = {
  readonly fetch: (url: string) => Promise<Response>;
  readonly now: () => number;
  readonly context?: AudioContextLike | null;
  readonly shown?: () => boolean;
  readonly gestures?: EventTarget;
  readonly maxEffectVoices?: number;
  readonly isMuted?: () => boolean;
};

const ACTIVATION_EVENTS = ['pointerup', 'keydown'] as const;

function onGestureUnlock(target: EventTarget, unlock: () => void): () => void {
  for (const name of ACTIVATION_EVENTS) {
    target.addEventListener(name, unlock, { capture: true, passive: true });
  }
  return () => {
    for (const name of ACTIVATION_EVENTS) {
      target.removeEventListener(name, unlock, { capture: true });
    }
  };
}

function whenShown(
  channel: EffectChannel | undefined,
  shown: () => boolean
): EffectChannel | undefined {
  if (channel === undefined) return undefined;
  return {
    ...channel,
    play: (next) => (shown() ? channel.play(next) : undefined),
  };
}

function pageIsShown(): boolean {
  return (
    typeof document === 'undefined' || document.visibilityState !== 'hidden'
  );
}

function decodeWithContext(
  context: AudioContextLike,
  data: ArrayBuffer
): Promise<AudioBufferLike> {
  return new Promise((resolve, reject) => {
    const alsoReturned = context.decodeAudioData(data, resolve, reject);
    if (alsoReturned instanceof Promise) alsoReturned.catch(() => undefined);
  });
}

function createDecodedCache(
  fetchBytes: (url: string) => Promise<ArrayBuffer>,
  getContext: () => AudioContextLike
): (url: string) => Promise<AudioBufferLike> {
  const cache = new Map<string, Promise<AudioBufferLike>>();
  return (url) => {
    const baseUrl = url.split('#')[0] ?? url;
    const hit = cache.get(baseUrl);
    if (hit !== undefined) {
      cache.delete(baseUrl);
      cache.set(baseUrl, hit);
      return hit;
    }
    const created = fetchBytes(baseUrl)
      .then((data) => decodeWithContext(getContext(), data))
      .catch((error: unknown) => {
        cache.delete(baseUrl);
        throw error;
      });
    cache.set(baseUrl, created);
    const overflow = cache.size - MAX_DECODED_BUFFERS;
    for (let i = 0; i < overflow; i += 1) {
      const oldest = cache.keys().next().value;
      if (oldest === undefined) break;
      cache.delete(oldest);
    }
    return created;
  };
}

function createEngineAccessor(
  options: WebAudioPlaybackOptions,
  onResume: (listener: () => void) => () => void
): () => BufferAudioEngine | null {
  let context = options.context;
  let cachedEngine: BufferAudioEngine | null | undefined;
  return () => {
    if (cachedEngine !== undefined) return cachedEngine;
    if (context === undefined) context = createPageContext();
    if (context === null) {
      cachedEngine = null;
      return null;
    }
    const activeContext = context;
    const load = async (url: string): Promise<ArrayBuffer> => {
      const response = await options.fetch(url);
      if (!response.ok) throw new Error(`sound ${url}: ${response.status}`);
      return response.arrayBuffer();
    };
    cachedEngine = {
      context: activeContext,
      load,
      loadBuffer: createDecodedCache(load, () => activeContext),
      onResume,
      now: options.now,
    };
    return cachedEngine;
  };
}

function webPlayerOf(
  players: WeakMap<AudioPlayerHandle, WebPlayer>,
  player: AudioPlayerHandle
): WebPlayer {
  const found = players.get(player);
  if (found === undefined) {
    throw new Error('expected web audio player to be present');
  }
  return found;
}

export function createWebAudioPlaybackPort(
  options: WebAudioPlaybackOptions
): AudioPlaybackPort & {
  readonly prepareContext: () => void;
  readonly dispose: () => void;
} {
  const resumeListeners = new Set<() => void>();
  const subscribeResume = (listener: () => void): (() => void) => {
    resumeListeners.add(listener);
    return () => {
      resumeListeners.delete(listener);
    };
  };
  const notifyResumed = (): void => {
    for (const listener of [...resumeListeners]) listener();
  };
  const engine = createEngineAccessor(options, subscribeResume);
  const effects = createEffectChannel(options.maxEffectVoices ?? 1);
  const music = createEffectChannel(1);
  const players = new WeakMap<AudioPlayerHandle, WebPlayer>();
  const shown = options.shown ?? pageIsShown;
  const isMuted = options.isMuted ?? (() => false);
  const gestures =
    options.gestures ??
    (typeof document === 'undefined' ? undefined : document);
  let disposed = false;
  let stopGestures: (() => void) | null = null;
  let watchedContext: AudioContextLike | null = null;
  const detachGestures = (): void => {
    stopGestures?.();
    stopGestures = null;
  };
  const onContextStateChange = (): void => {
    if (disposed || watchedContext === null) return;
    if (watchedContext.state === 'running') {
      detachGestures();
      notifyResumed();
      return;
    }
    if (
      watchedContext.state === 'suspended' ||
      watchedContext.state === 'interrupted'
    ) {
      ensureGestures();
    }
  };
  const watchContext = (context: AudioContextLike | undefined): void => {
    if (context === undefined || watchedContext === context) return;
    watchedContext?.removeEventListener?.('statechange', onContextStateChange);
    watchedContext = context;
    context.addEventListener?.('statechange', onContextStateChange);
  };
  const handleGestureUnlock = (): void => {
    if (disposed || isMuted()) return;
    const context = engine()?.context;
    if (context === undefined) return;
    watchContext(context);
    if (context.state === 'running') {
      detachGestures();
      notifyResumed();
      return;
    }
    if (context.state === 'suspended' || context.state === 'interrupted') {
      void context
        .resume()
        .then(() => {
          if (!disposed && context.state === 'running') {
            detachGestures();
            notifyResumed();
          }
        })
        .catch(() => undefined);
    }
  };
  const ensureGestures = (): void => {
    if (disposed || gestures === undefined || stopGestures !== null) return;
    stopGestures = onGestureUnlock(gestures, handleGestureUnlock);
  };
  ensureGestures();
  return {
    prepareContext: () => {
      if (shown()) engine();
    },
    dispose: () => {
      disposed = true;
      detachGestures();
      resumeListeners.clear();
      watchedContext?.removeEventListener?.(
        'statechange',
        onContextStateChange
      );
      watchedContext = null;
    },
    setForeground: (active) => {
      const context = engine()?.context;
      if (context === undefined) return;
      if (!active) {
        void context.suspend?.().catch(() => undefined);
      } else if (
        context.state === 'suspended' ||
        context.state === 'interrupted'
      ) {
        void context
          .resume()
          .then(() => {
            if (!disposed && context.state === 'running') notifyResumed();
          })
          .catch(() => undefined);
      }
    },
    createPlayer: (source, kind) => {
      const channel =
        kind === 'speech' ? undefined : kind === 'music' ? music : effects;
      const player = createWebPlayer(
        engine,
        source,
        kind === 'music' ? channel : whenShown(channel, shown),
        kind === 'music'
      );
      players.set(player, player);
      return player;
    },
    getStatus: (player) => webPlayerOf(players, player).__status(),
    subscribeStatus(player, listener) {
      const listeners = webPlayerOf(players, player).__listeners;
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
