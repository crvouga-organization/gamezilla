import { present } from '@pkgs/assert-root-shared-ts/present';
import type {
  AudioPlaybackPort,
  AudioPlayerHandle,
} from '@pkgs/sounds-shared-ts/ports';
import type { OfflineNetworkController } from './offline-network-controller';
import { offlineNetworkError } from './offline-network-http';

const BUNDLED_LOCAL_SCHEME_RE = /^(blob:|data:|file:|capacitor:|ionic:)/i;
const BUNDLED_ASSET_PATH_RE =
  /(?:^|\/)(?:assets\/[^?#]+\.(?:mp3|ogg|wav)|pkgs\/sounds-shared-ts\/assets\/[^?#]+\.(?:mp3|ogg|wav))(?:\?.*)?$/i;

function currentGlobalOrigin(): string | null {
  const loc: unknown = globalThis.location;
  if (loc === null || typeof loc !== 'object' || !('origin' in loc))
    return null;
  return typeof loc.origin === 'string' ? loc.origin : null;
}

function isBundledOriginUrl(uri: string): boolean {
  if (!BUNDLED_ASSET_PATH_RE.test(uri)) return false;
  if (uri.startsWith('/') || uri.startsWith('./') || uri.startsWith('../')) {
    return true;
  }
  const currentOrigin = currentGlobalOrigin();
  if (currentOrigin === null) return false;
  try {
    return new URL(uri).origin === currentOrigin;
  } catch {
    return false;
  }
}

function localAudioSource(source: unknown): boolean {
  if (source === undefined || source === null) return true;
  const uri =
    source instanceof URL
      ? source.href
      : typeof source === 'object' && 'uri' in source
        ? source.uri
        : source;
  return (
    typeof uri === 'string' &&
    (BUNDLED_LOCAL_SCHEME_RE.test(uri) || isBundledOriginUrl(uri))
  );
}

function createOfflinePlayer(
  offline: OfflineNetworkController,
  audio: AudioPlaybackPort,
  ...[source, kind]: Parameters<AudioPlaybackPort['createPlayer']>
): { player: AudioPlayerHandle; inner: AudioPlayerHandle } {
  let requested = source;
  let removed = false;
  const allowed = (): boolean =>
    !offline.isOffline() || localAudioSource(requested);
  const inner = audio.createPlayer(allowed() ? requested : undefined, kind);
  const stopOffline = offline.subscribe(() => {
    if (!localAudioSource(requested)) {
      inner.pause();
      inner.replace(allowed() ? requested : undefined);
    }
  });
  const player: AudioPlayerHandle = {
    get volume() {
      return inner.volume;
    },
    set volume(value) {
      inner.volume = value;
    },
    get cue() {
      return inner.cue;
    },
    set cue(value) {
      inner.cue = value;
    },
    play: () =>
      allowed() ? inner.play() : Promise.reject(offlineNetworkError()),
    pause: () => inner.pause(),
    seekTo: (seconds) => inner.seekTo(seconds),
    replace(next) {
      if (removed) return;
      requested = next;
      inner.replace(allowed() ? next : undefined);
    },
    remove() {
      if (removed) return;
      removed = true;
      stopOffline();
      inner.remove();
    },
  };
  return { player, inner };
}

export function createOfflineAudioPlayback(
  offline: OfflineNetworkController,
  audio: AudioPlaybackPort
): AudioPlaybackPort {
  const players = new WeakMap<AudioPlayerHandle, AudioPlayerHandle>();
  const unwrap = (player: AudioPlayerHandle): AudioPlayerHandle => {
    const inner = players.get(player);
    if (inner === undefined) throw new Error('Unknown offline audio player');
    return inner;
  };
  return {
    createPlayer(source, kind) {
      const { player, inner } = createOfflinePlayer(
        offline,
        audio,
        source,
        kind
      );
      players.set(player, inner);
      return player;
    },
    getStatus: (player) => audio.getStatus(unwrap(player)),
    subscribeStatus: (player, listener) =>
      audio.subscribeStatus(unwrap(player), listener),
    ...optionalPortMethods(audio),
  };
}

function optionalPortMethods(
  audio: AudioPlaybackPort
): Pick<
  AudioPlaybackPort,
  | 'canPlayCues'
  | 'prepareForInteraction'
  | 'setAudioModeAsync'
  | 'setForeground'
> {
  return {
    ...(audio.canPlayCues === undefined
      ? {}
      : { canPlayCues: audio.canPlayCues }),
    ...(audio.prepareForInteraction === undefined
      ? {}
      : { prepareForInteraction: audio.prepareForInteraction }),
    ...(audio.setForeground === undefined
      ? {}
      : { setForeground: audio.setForeground }),
    ...(audio.setAudioModeAsync === undefined
      ? {}
      : {
          setAudioModeAsync: (mode: unknown) =>
            present(audio.setAudioModeAsync, 'audio.setAudioModeAsync')(mode),
        }),
  };
}
