import { describe, expect, test } from 'bun:test';
import { createInMemoryAudioPlaybackPort } from '@pkgs/sounds-shared-ts/in-memory-audio-playback-port';
import type { AudioPlayerKind } from '@pkgs/sounds-shared-ts/ports';
import { createOfflineAudioPlayback } from '../src/offline-network-audio';
import type { OfflineNetworkController } from '../src/offline-network-controller';

function makeStubOffline(initial: boolean): OfflineNetworkController {
  let offline = initial;
  const listeners = new Set<(next: boolean) => void>();
  return {
    ready: () => Promise.resolve(),
    persisted: () => Promise.resolve(),
    isOffline: () => offline,
    setOffline: async (next: boolean) => {
      offline = next;
      for (const listener of listeners) listener(next);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

describe('offline audio playback boundary', () => {
  test('allows bundled local game audio assets offline, blocks remote network audio, and forwards player kind', async () => {
    const offline = makeStubOffline(true);

    const inner = createInMemoryAudioPlaybackPort();
    const kindsSeen: Array<AudioPlayerKind | undefined> = [];
    const wrapped = createOfflineAudioPlayback(offline, {
      ...inner,
      createPlayer(source, kind) {
        kindsSeen.push(kind);
        return inner.createPlayer(source, kind);
      },
    });

    const bundledLocal = wrapped.createPlayer(
      '/assets/tabletop-oak-move/1.mp3',
      'effect'
    );
    await bundledLocal.play();
    const firstPlayer = inner.players()[0];
    expect(firstPlayer).toBeDefined();
    if (firstPlayer !== undefined) {
      expect(inner.getStatus(firstPlayer).playing).toBe(true);
    }

    const bundledMusic = wrapped.createPlayer(
      'file:///app/assets/ambience-ocean/1.mp3',
      'music'
    );
    await bundledMusic.play();
    expect(kindsSeen).toEqual(['effect', 'music']);

    const remoteTts = wrapped.createPlayer(
      'https://tts.example.invalid/speech.mp3',
      'speech'
    );
    await expect(remoteTts.play()).rejects.toThrow();
    expect(kindsSeen).toEqual(['effect', 'music', 'speech']);

    bundledLocal.remove();
    bundledMusic.remove();
    remoteTts.remove();
  });
});
