import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type {
  AudioPlaybackPort,
  AudioPlayerHandle,
  AudioPlayerStatus,
} from '@pkgs/sounds-shared-ts/ports';
import { isReleasedSharedObjectError } from '@pkgs/sounds-shared-ts/safe-audio-play';
import { SONIC_SPEECH } from '@pkgs/sounds-shared-ts/sonic-identity';

export type TtsPlayerSnapshot = {
  readonly isPlaying: boolean;
  readonly currentUrl: string | null;
  readonly durationMs: number | null;
};

export type TtsPlayerController = {
  readonly getSnapshot: () => TtsPlayerSnapshot;
  readonly subscribe: (listener: () => void) => () => void;
  readonly play: (url: string) => Promise<void>;
  readonly settledStart: () => Promise<void>;
  readonly syncVolume: () => void;
  readonly stop: () => void;
  readonly dispose: () => void;
};

function clampVolume(value: number): number {
  if (!Number.isFinite(value)) return SONIC_SPEECH.playbackGain;
  return Math.min(1, Math.max(0, value));
}

function rethrowUnlessReleased(error: unknown): void {
  if (!isReleasedSharedObjectError(error)) throw error;
}

class TtsPlayerControllerImpl implements TtsPlayerController {
  private readonly listeners = new Set<() => void>();
  private player: AudioPlayerHandle | null = null;
  private unsubscribeStatus: (() => void) | null = null;
  private status: AudioPlayerStatus | null = null;
  private currentUrl: string | null = null;
  private requestedUrl: string | null = null;
  private requestVersion = 0;
  private seekingVersion: number | null = null;
  private playingLeadIn = false;
  private start: Promise<void> = Promise.resolve();
  private settleStart: (() => void) | null = null;
  private snapshot: TtsPlayerSnapshot = {
    isPlaying: false,
    currentUrl: null,
    durationMs: null,
  };

  constructor(
    private readonly audio: AudioPlaybackPort,
    private readonly volume: () => number = () => SONIC_SPEECH.playbackGain
  ) {}

  readonly getSnapshot = (): TtsPlayerSnapshot => this.snapshot;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  readonly settledStart = (): Promise<void> => this.start;

  readonly syncVolume = (): void => {
    const level = clampVolume(this.volume());
    if (level <= 0) {
      this.stop();
      return;
    }
    if (this.player !== null) this.player.volume = level;
  };

  readonly play = async (url: string): Promise<void> => {
    const version = ++this.requestVersion;
    this.release();
    const level = clampVolume(this.volume());
    if (level <= 0) {
      this.stop();
      return;
    }
    this.start = new Promise<void>((resolve) => {
      this.settleStart = resolve;
    });
    const target = this.ensurePlayer();
    target.volume = level;
    this.requestedUrl = url;
    if (this.currentUrl === url) {
      await target.seekTo(0);
      if (this.requestVersion !== version || this.requestedUrl !== url) return;
      this.issuePlay(target);
      this.requestedUrl = null;
      return;
    }
    this.currentUrl = url;
    this.status = null;
    target.replace({ uri: url });
    this.notify();
    const loaded = this.audio.getStatus(target);
    if (loaded.isLoaded) this.onStatus(loaded);
  };

  readonly stop = (): void => {
    this.requestVersion += 1;
    this.requestedUrl = null;
    this.playingLeadIn = false;
    this.release();
    if (this.player !== null && this.currentUrl !== null) {
      try {
        this.player.pause();
      } catch (error) {
        rethrowUnlessReleased(error);
      }
    }
    this.notify();
  };

  readonly dispose = (): void => {
    this.requestVersion += 1;
    this.requestedUrl = null;
    this.release();
    this.unsubscribeStatus?.();
    this.unsubscribeStatus = null;
    try {
      this.player?.remove();
    } catch (error) {
      rethrowUnlessReleased(error);
    }
    this.player = null;
    this.listeners.clear();
  };

  private release(): void {
    assert.nonNegativeInteger(
      this.requestVersion,
      'player requestVersion must be a non-negative integer'
    );
    const settle = this.settleStart;
    this.settleStart = null;
    settle?.();
  }

  private notify(): void {
    assert.nonNegativeInteger(
      this.requestVersion,
      'player requestVersion must be a non-negative integer'
    );
    const duration = this.status?.duration ?? 0;
    this.snapshot = {
      isPlaying: (this.status?.playing ?? false) || this.playingLeadIn,
      currentUrl: this.currentUrl,
      durationMs: duration > 0 ? Math.round(duration * 1000) : null,
    };
    for (const listener of [...this.listeners]) listener();
  }

  private ensurePlayer(): AudioPlayerHandle {
    assert.nonNegativeInteger(
      this.requestVersion,
      'player requestVersion must be a non-negative integer'
    );
    if (this.player !== null) return this.player;
    const player = this.audio.createPlayer(undefined, 'speech');
    player.volume = clampVolume(this.volume());
    this.player = player;
    this.unsubscribeStatus = this.audio.subscribeStatus(player, (status) =>
      this.onStatus(status)
    );
    this.status = this.audio.getStatus(player);
    return player;
  }

  private onStatus(next: AudioPlayerStatus): void {
    assert.defined(next, 'audio player status must be defined');
    this.status = next;
    if (next.playing) this.playingLeadIn = false;
    const url = this.requestedUrl;
    if (
      url !== null &&
      url === this.currentUrl &&
      this.seekingVersion !== this.requestVersion &&
      next.isLoaded &&
      this.player !== null
    ) {
      this.seekThenPlay(this.player, url);
    }
    this.notify();
  }

  private seekThenPlay(target: AudioPlayerHandle, url: string): void {
    assert.nonEmptyString(url, 'seekThenPlay url must be non-empty');
    const version = this.requestVersion;
    this.seekingVersion = version;
    void target.seekTo(0).finally(() => {
      if (this.seekingVersion === version) this.seekingVersion = null;
      if (this.requestVersion !== version || this.requestedUrl !== url) return;
      this.issuePlay(target);
      this.requestedUrl = null;
    });
  }

  private issuePlay(target: AudioPlayerHandle): void {
    assert.defined(target, 'issuePlay target player must be defined');
    const level = clampVolume(this.volume());
    if (level <= 0) {
      this.release();
      return;
    }
    target.volume = level;
    this.playingLeadIn = true;
    this.notify();
    const clearLeadIn = (): void => {
      this.playingLeadIn = false;
      this.notify();
      this.release();
    };
    try {
      const result = target.play();
      if (result !== undefined && typeof result.then === 'function') {
        void result.then(
          () => this.release(),
          () => {
            clearLeadIn();
          }
        );
      } else {
        this.release();
      }
    } catch {
      clearLeadIn();
    }
  }
}

export function createTtsPlayerController(args: {
  readonly audio: AudioPlaybackPort;
  readonly volume?: (() => number) | undefined;
}): TtsPlayerController {
  return new TtsPlayerControllerImpl(args.audio, args.volume);
}
