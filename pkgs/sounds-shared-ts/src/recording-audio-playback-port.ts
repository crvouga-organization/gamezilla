import type {
  AudioPlaybackPort,
  AudioPlayerHandle,
  AudioPlayerKind,
  AudioPlayerStatus,
} from './ports';

export type RecordingAudioPlaybackPort = AudioPlaybackPort & {
  readonly players: () => readonly AudioPlayerHandle[];
  readonly playedSources: () => readonly unknown[];
  readonly getSource: (player: AudioPlayerHandle) => unknown;
  readonly failNextMatching: (match: (source: unknown) => boolean) => void;
  readonly failures: () => number;
};

type RecordingState = {
  readonly base: AudioPlaybackPort;
  readonly created: AudioPlayerHandle[];
  readonly played: unknown[];
  readonly underlying: Map<AudioPlayerHandle, AudioPlayerHandle>;
  readonly sources: Map<AudioPlayerHandle, unknown>;
  failWhen: ((source: unknown) => boolean) | null;
  failures: number;
};

function unwrap(
  state: RecordingState,
  player: AudioPlayerHandle
): AudioPlayerHandle {
  const actual = state.underlying.get(player);
  if (actual === undefined) throw new Error('Unknown recorded audio player');
  return actual;
}

function heardSource(source: unknown, cue: string | undefined): unknown {
  if (cue === undefined || typeof source !== 'string' || source.includes('#'))
    return source;
  return `${source}#event=${cue}`;
}

function createRecordedPlayer(
  state: RecordingState,
  actual: AudioPlayerHandle,
  source: unknown
): AudioPlayerHandle {
  const { played, sources } = state;
  const player: AudioPlayerHandle = {
    get cue() {
      return actual.cue;
    },
    set cue(value) {
      actual.cue = value;
    },
    get volume() {
      return actual.volume;
    },
    set volume(value) {
      actual.volume = value;
    },
    get playbackRate() {
      return actual.playbackRate;
    },
    set playbackRate(value) {
      actual.playbackRate = value;
    },
    play: () => {
      const result = actual.play();
      played.push(heardSource(sources.get(player), actual.cue));
      return result;
    },
    pause: () => actual.pause(),
    seekTo: (seconds) => actual.seekTo(seconds),
    replace: (next) => {
      sources.set(player, next);
      actual.replace(next);
    },
    remove: () => actual.remove(),
  };
  sources.set(player, source);
  return player;
}

function createRecording(
  state: RecordingState,
  source: unknown,
  kind?: AudioPlayerKind
): AudioPlayerHandle {
  if (state.failWhen?.(source)) {
    state.failWhen = null;
    state.failures++;
    throw new Error('Audio device unavailable');
  }
  const actual = state.base.createPlayer(source, kind);
  const player = createRecordedPlayer(state, actual, source);
  state.underlying.set(player, actual);
  state.created.push(player);
  return player;
}

function audioModeFrom(base: AudioPlaybackPort): {
  readonly setAudioModeAsync?: (mode: unknown) => Promise<void>;
} {
  if (base.setAudioModeAsync === undefined) return {};
  const setAudioMode = base.setAudioModeAsync.bind(base);
  return { setAudioModeAsync: (mode) => setAudioMode(mode) };
}

export function recordAudioPlayback(
  base: AudioPlaybackPort
): RecordingAudioPlaybackPort {
  const state: RecordingState = {
    base,
    created: [],
    played: [],
    underlying: new Map(),
    sources: new Map(),
    failWhen: null,
    failures: 0,
  };
  return {
    createPlayer: (source, kind) => createRecording(state, source, kind),
    getStatus: (player): AudioPlayerStatus =>
      base.getStatus(unwrap(state, player)),
    subscribeStatus: (player, listener) =>
      base.subscribeStatus(unwrap(state, player), listener),
    ...audioModeFrom(base),
    players: () => state.created,
    playedSources: () => [...state.played],
    getSource: (player) => state.sources.get(player),
    failNextMatching: (match) => {
      state.failWhen = match;
    },
    failures: () => state.failures,
  };
}
