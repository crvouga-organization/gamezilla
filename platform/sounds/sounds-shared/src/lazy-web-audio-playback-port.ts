import type {
  AudioPlaybackPort,
  AudioPlayerHandle,
  AudioPlayerKind,
  AudioPlayerStatus,
} from './ports';

const IDLE_PLAYER_STATUS: AudioPlayerStatus = {
  playing: false,
  isLoaded: false,
  duration: 0,
  currentTime: 0,
  didJustFinish: false,
};

function attachRealPlayer(args: {
  readonly port: AudioPlaybackPort;
  readonly source: unknown;
  readonly kind: AudioPlayerKind | undefined;
  readonly volume: number;
  readonly playbackRate: number;
  readonly pendingPlay: boolean;
  readonly pendingSeek: number | null;
  readonly statusListeners: ReadonlySet<(status: AudioPlayerStatus) => void>;
}): {
  readonly real: AudioPlayerHandle;
  readonly unsubs: (() => void)[];
} {
  const real = args.port.createPlayer(args.source, args.kind);
  real.volume = args.volume;
  real.playbackRate = args.playbackRate;
  const unsubs = [...args.statusListeners].map((cb) =>
    args.port.subscribeStatus(real, cb)
  );
  if (args.pendingSeek !== null) void real.seekTo(args.pendingSeek);
  if (args.pendingPlay) void real.play();
  return { real, unsubs };
}

type ProxyAudioState = {
  source: unknown;
  volume: number;
  playbackRate: number;
  pendingPlay: boolean;
  pendingSeek: number | null;
  removed: boolean;
  real: AudioPlayerHandle | null;
  readonly statusListeners: Set<(status: AudioPlayerStatus) => void>;
  readonly unsubs: (() => void)[];
};

function buildProxyMethods(
  state: ProxyAudioState
): Omit<AudioPlayerHandle, 'volume'> {
  return {
    play: () => {
      if (state.real !== null) return state.real.play();
      state.pendingPlay = true;
    },
    pause: () => {
      state.pendingPlay = false;
      state.real?.pause();
    },
    seekTo: async (seconds) => {
      if (state.real !== null) return state.real.seekTo(seconds);
      state.pendingSeek = seconds;
    },
    replace: (nextSource) => {
      state.source = nextSource;
      state.real?.replace(nextSource);
    },
    remove: () => {
      state.removed = true;
      for (const stop of state.unsubs.splice(0)) stop();
      state.statusListeners.clear();
      state.real?.remove();
    },
  };
}

function createProxyAudioPlayer(args: {
  readonly ensurePort: () => Promise<AudioPlaybackPort>;
  readonly realPlayers: WeakMap<AudioPlayerHandle, AudioPlayerHandle>;
  readonly initialSource?: unknown;
  readonly kind?: AudioPlayerKind | undefined;
}): AudioPlayerHandle {
  const state: ProxyAudioState = {
    source: args.initialSource,
    volume: 1,
    playbackRate: 1,
    pendingPlay: false,
    pendingSeek: null,
    removed: false,
    real: null,
    statusListeners: new Set(),
    unsubs: [],
  };
  const proxy: AudioPlayerHandle = {
    get volume() {
      return state.real !== null ? state.real.volume : state.volume;
    },
    set volume(next: number) {
      state.volume = next;
      if (state.real !== null) state.real.volume = next;
    },
    get playbackRate() {
      return state.real !== null
        ? (state.real.playbackRate ?? state.playbackRate)
        : state.playbackRate;
    },
    set playbackRate(next: number | undefined) {
      const rate = next ?? 1;
      state.playbackRate = rate;
      if (state.real !== null) state.real.playbackRate = rate;
    },
    ...buildProxyMethods(state),
  };
  void args.ensurePort().then((port) => {
    if (state.removed) return;
    const attached = attachRealPlayer({
      port,
      source: state.source,
      kind: args.kind,
      volume: state.volume,
      playbackRate: state.playbackRate,
      pendingPlay: state.pendingPlay,
      pendingSeek: state.pendingSeek,
      statusListeners: state.statusListeners,
    });
    state.real = attached.real;
    args.realPlayers.set(proxy, state.real);
    state.unsubs.push(...attached.unsubs);
  });
  return proxy;
}

type LazyPortState = {
  loadedPort: AudioPlaybackPort | null;
  pendingPort: Promise<AudioPlaybackPort> | null;
  pendingMode: unknown;
  hasPendingMode: boolean;
  pendingForeground: boolean | undefined;
};

type LoadedAudioPort = AudioPlaybackPort & {
  readonly prepareContext?: (() => void) | undefined;
};

function createLazyPortLoader(
  state: LazyPortState,
  loadPort: () => Promise<LoadedAudioPort>,
  afterLoad?: () => Promise<void>
): () => Promise<AudioPlaybackPort> {
  return () => {
    if (state.loadedPort !== null) return Promise.resolve(state.loadedPort);
    state.pendingPort ??= loadPort()
      .then(async (port) => {
        if (afterLoad !== undefined) {
          await afterLoad();
          port.prepareContext?.();
          await afterLoad();
        }
        state.loadedPort = port;
        if (state.pendingForeground !== undefined) {
          port.setForeground?.(state.pendingForeground);
        }
        if (state.hasPendingMode) {
          state.hasPendingMode = false;
          void port.setAudioModeAsync?.(state.pendingMode);
        }
        return port;
      })
      .catch((error: unknown) => {
        state.pendingPort = null;
        throw error;
      });
    return state.pendingPort;
  };
}

function subscribeLazyStatus(args: {
  readonly state: LazyPortState;
  readonly ensurePort: () => Promise<AudioPlaybackPort>;
  readonly realPlayers: WeakMap<AudioPlayerHandle, AudioPlayerHandle>;
  readonly player: AudioPlayerHandle;
  readonly listener: (status: AudioPlayerStatus) => void;
}): () => void {
  const target = args.realPlayers.get(args.player) ?? args.player;
  if (args.state.loadedPort !== null) {
    return args.state.loadedPort.subscribeStatus(target, args.listener);
  }
  let unsub: (() => void) | undefined;
  let cancelled = false;
  void args.ensurePort().then((port) => {
    if (!cancelled) {
      unsub = port.subscribeStatus(
        args.realPlayers.get(args.player) ?? args.player,
        args.listener
      );
    }
  });
  return () => {
    cancelled = true;
    unsub?.();
  };
}

export function createLazyWebAudioPlaybackPort(args: {
  readonly loadPort: () => Promise<LoadedAudioPort>;
  readonly canPlayCues: () => boolean;
  readonly afterLoad?: (() => Promise<void>) | undefined;
}): AudioPlaybackPort {
  const state: LazyPortState = {
    loadedPort: null,
    pendingPort: null,
    pendingMode: undefined,
    hasPendingMode: false,
    pendingForeground: undefined,
  };
  const realPlayers = new WeakMap<AudioPlayerHandle, AudioPlayerHandle>();
  const ensurePort = createLazyPortLoader(state, args.loadPort, args.afterLoad);
  return {
    createPlayer: (source, kind) =>
      state.loadedPort !== null
        ? state.loadedPort.createPlayer(source, kind)
        : createProxyAudioPlayer({
            ensurePort,
            realPlayers,
            initialSource: source,
            kind,
          }),
    getStatus: (player) =>
      state.loadedPort === null
        ? IDLE_PLAYER_STATUS
        : state.loadedPort.getStatus(realPlayers.get(player) ?? player),
    subscribeStatus: (player, listener) =>
      subscribeLazyStatus({ state, ensurePort, realPlayers, player, listener }),
    setAudioModeAsync: async (mode) => {
      if (state.loadedPort !== null)
        return state.loadedPort.setAudioModeAsync?.(mode);
      state.hasPendingMode = true;
      state.pendingMode = mode;
    },
    canPlayCues: args.canPlayCues,
    setForeground: (active) => {
      state.pendingForeground = active;
      state.loadedPort?.setForeground?.(active);
    },
    dispose: () => {
      state.loadedPort?.dispose?.();
    },
  };
}
