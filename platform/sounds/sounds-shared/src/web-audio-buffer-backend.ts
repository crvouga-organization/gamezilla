import { recordAudioFailure } from './audio-failure';
import type { AudioPlayerStatus } from './ports';

export const START_WINDOW_MS = 400;

export type AudioBufferLike = { readonly duration: number };

export type AudioSourceNodeLike = {
  buffer: AudioBufferLike | null;
  loop?: boolean;
  readonly playbackRate?: { value: number };
  onended: (() => void) | null;
  connect(destination: unknown): unknown;
  disconnect(): void;
  start(when?: number, offset?: number): void;
  stop(): void;
};

type AudioGainParamLike = {
  value: number;
  cancelScheduledValues?: (startTime: number) => unknown;
  setValueAtTime?: (value: number, startTime: number) => unknown;
  linearRampToValueAtTime?: (value: number, endTime: number) => unknown;
};

type AudioGainNodeLike = {
  readonly gain: AudioGainParamLike;
  connect(destination: unknown): unknown;
  disconnect(): void;
};

export type AudioContextLike = {
  readonly state: string;
  readonly currentTime: number;
  readonly destination: unknown;
  resume(): Promise<void>;
  suspend?: () => Promise<void>;
  addEventListener?: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
  createBufferSource(): AudioSourceNodeLike;
  createGain(): AudioGainNodeLike;
  decodeAudioData(
    data: ArrayBuffer,
    onDecoded: (buffer: AudioBufferLike) => void,
    onError: (error: unknown) => void
  ): unknown;
};

export type BufferAudioEngine = {
  readonly context: AudioContextLike;
  readonly load: (url: string) => Promise<ArrayBuffer>;
  readonly loadBuffer?: (url: string) => Promise<AudioBufferLike>;
  readonly onResume?: (listener: () => void) => () => void;
  readonly now: () => number;
};

export type PlayerBackend = {
  play(): void | Promise<void>;
  pause(): void;
  seekTo(seconds: number): void;
  setVolume(value: number): void;
  setPlaybackRate?(value: number): void;
  status(): Omit<AudioPlayerStatus, 'didJustFinish'>;
  dispose(): void;
};

export type PlayerBackendEvents = {
  readonly changed: () => void;
  readonly ended: () => void;
  readonly failed?: () => void;
};

function decode(
  context: AudioContextLike,
  data: ArrayBuffer
): Promise<AudioBufferLike> {
  return new Promise((resolve, reject) => {
    const alsoReturned = context.decodeAudioData(data, resolve, reject);
    if (alsoReturned instanceof Promise) alsoReturned.catch(() => undefined);
  });
}

type Playback = {
  readonly source: AudioSourceNodeLike;
  readonly rate: number;
  startedAt: number;
};

type Playhead = {
  readonly engine: BufferAudioEngine;
  readonly gain: AudioGainNodeLike;
  readonly events: PlayerBackendEvents;
  readonly loop: boolean;
  buffer: AudioBufferLike | null;
  playback: Playback | null;
  playbackRate: number;
  offset: number;
  wantedAt: number | null;
  disposed: boolean;
};

function stop(head: Playhead): void {
  const current = head.playback;
  if (current === null) return;
  head.playback = null;
  current.source.onended = null;
  try {
    current.source.stop();
  } catch (error) {
    recordAudioFailure('stop buffer source', error);
  }
  current.source.disconnect();
}

function begin(head: Playhead, decoded: AudioBufferLike): void {
  const context = head.engine.context;
  stop(head);
  if (head.offset >= decoded.duration) head.offset = 0;
  const source = context.createBufferSource();
  source.buffer = decoded;
  if (head.loop) source.loop = true;
  if (source.playbackRate !== undefined) {
    source.playbackRate.value = head.playbackRate;
  }
  source.connect(head.gain);
  source.onended = () => {
    if (head.playback?.source !== source) return;
    head.playback = null;
    head.offset = decoded.duration;
    source.disconnect();
    head.events.ended();
  };
  head.playback = {
    source,
    rate: head.playbackRate,
    startedAt: context.currentTime,
  };
  source.start(0, head.offset);
  head.events.changed();
}

function startIfWanted(head: Playhead): void {
  if (head.wantedAt === null || head.buffer === null || head.disposed) return;
  if (head.engine.context.state !== 'running') return;
  const stale =
    !head.loop && head.engine.now() - head.wantedAt > START_WINDOW_MS;
  head.wantedAt = null;
  if (!stale) begin(head, head.buffer);
}

const decodedBufferCache = new WeakMap<
  AudioContextLike,
  Map<string, Promise<AudioBufferLike>>
>();

function loadDecodedBuffer(
  engine: BufferAudioEngine,
  url: string
): Promise<AudioBufferLike> {
  const cacheKey = url.split('#')[0] ?? url;
  let byUrl = decodedBufferCache.get(engine.context);
  if (byUrl === undefined) {
    byUrl = new Map();
    decodedBufferCache.set(engine.context, byUrl);
  }
  const cached = byUrl.get(cacheKey);
  if (cached !== undefined) return cached;
  const pending = engine
    .load(cacheKey)
    .then((data) => decode(engine.context, data))
    .catch((error: unknown) => {
      if (byUrl.get(cacheKey) === pending) byUrl.delete(cacheKey);
      throw error;
    });
  byUrl.set(cacheKey, pending);
  return pending;
}

function load(head: Playhead, url: string): void {
  const promise =
    head.engine.loadBuffer !== undefined
      ? head.engine.loadBuffer(url)
      : loadDecodedBuffer(head.engine, url);
  void promise
    .then((decoded) => {
      if (head.disposed) return;
      head.buffer = decoded;
      head.events.changed();
      startIfWanted(head);
    })
    .catch(() => undefined);
}

function rampGain(
  context: AudioContextLike,
  param: AudioGainParamLike,
  target: number,
  rampSeconds: number
): void {
  if (
    typeof param.setValueAtTime === 'function' &&
    typeof param.linearRampToValueAtTime === 'function'
  ) {
    const now = context.currentTime;
    param.cancelScheduledValues?.(now);
    param.setValueAtTime(param.value, now);
    param.linearRampToValueAtTime(target, now + rampSeconds);
    return;
  }
  param.value = target;
}

function elapsed(head: Playhead): number {
  return head.playback === null
    ? 0
    : (head.engine.context.currentTime - head.playback.startedAt) *
        head.playback.rate;
}

type BufferBackendArgs = {
  readonly engine: BufferAudioEngine;
  readonly url: string;
  readonly volume: number;
  readonly playbackRate?: number | undefined;
  readonly events: PlayerBackendEvents;
  readonly loop?: boolean | undefined;
};

function createPlayhead(
  args: BufferBackendArgs,
  gain: AudioGainNodeLike
): Playhead {
  return {
    engine: args.engine,
    gain,
    events: args.events,
    loop: args.loop === true,
    buffer: null,
    playback: null,
    playbackRate: args.playbackRate ?? 1,
    offset: 0,
    wantedAt: null,
    disposed: false,
  };
}

function playBuffered(head: Playhead): void | Promise<void> {
  const context = head.engine.context;
  head.wantedAt = head.engine.now();
  if (context.state === 'running') {
    startIfWanted(head);
    return;
  }
  return context.resume().then(
    () => startIfWanted(head),
    () => undefined
  );
}

function pauseBuffered(head: Playhead): void {
  head.wantedAt = null;
  if (head.playback === null) return;
  head.offset += elapsed(head);
  stop(head);
  head.events.changed();
}

function seekBuffered(head: Playhead, seconds: number): void {
  head.offset = Math.max(0, seconds);
  if (head.playback !== null && head.buffer !== null) {
    begin(head, head.buffer);
  } else head.events.changed();
}

function statusBuffered(
  head: Playhead
): Omit<AudioPlayerStatus, 'didJustFinish'> {
  return {
    playing: head.playback !== null,
    isLoaded: head.buffer !== null,
    duration: head.buffer?.duration ?? 0,
    currentTime: head.offset + elapsed(head),
  };
}

function disposeBuffered(head: Playhead): void {
  head.disposed = true;
  head.wantedAt = null;
  stop(head);
  head.gain.disconnect();
}

export function createBufferBackend(args: BufferBackendArgs): PlayerBackend {
  const context = args.engine.context;
  const gain = context.createGain();
  gain.gain.value = args.volume;
  gain.connect(context.destination);
  const head = createPlayhead(args, gain);
  const stopResume = args.engine.onResume?.(() => {
    if (
      !head.disposed &&
      head.loop &&
      head.playback === null &&
      head.wantedAt !== null
    ) {
      startIfWanted(head);
    }
  });
  load(head, args.url);
  return {
    play: () => playBuffered(head),
    pause: () => pauseBuffered(head),
    seekTo: (seconds) => seekBuffered(head, seconds),
    setVolume(value) {
      if (head.playback === null) {
        gain.gain.cancelScheduledValues?.(context.currentTime);
        if (gain.gain.setValueAtTime) {
          gain.gain.setValueAtTime(value, context.currentTime);
        } else gain.gain.value = value;
        return;
      }
      rampGain(context, gain.gain, value, args.loop === true ? 0.04 : 0.015);
    },
    setPlaybackRate(value) {
      head.playbackRate = value;
    },
    status: () => statusBuffered(head),
    dispose: () => {
      stopResume?.();
      disposeBuffered(head);
    },
  };
}
