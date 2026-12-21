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
    setOffline: (next: boolean) =>
      new Promise<void>((resolve) => {
        offline = next;
        for (const listener of listeners) listener(next);

        resolve();
      }),
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

describe('offline audio playback boundary', () => {
  // regression: offline-media-fetch-leak
  test('allows bundled local game audio assets offline, blocks remote network audio, and forwards player kind', async () => {
    const offline = makeStubOffline(false);

    const inner = createInMemoryAudioPlaybackPort();
    const kindsSeen: (AudioPlayerKind | undefined)[] = [];
    const wrapped = createOfflineAudioPlayback(offline, {
      ...inner,
      createPlayer(source, kind) {
        kindsSeen.push(kind);
        return inner.createPlayer(source, kind);
      },
    });

    const remotePlayer = wrapped.createPlayer(
      'https://tts.example.invalid/initial.mp3',
      'speech'
    );
    const initialInner = inner.players()[0];
    expect(initialInner).toBeDefined();
    if (initialInner !== undefined) {
      expect(inner.getSource(initialInner)).toBe(
        'https://tts.example.invalid/initial.mp3'
      );
    }

    await offline.setOffline(true);
    if (initialInner !== undefined) {
      expect(inner.getSource(initialInner)).toBeUndefined();
    }
    remotePlayer.replace({ uri: 'https://tts.example.invalid/speech.mp3' });
    if (initialInner !== undefined) {
      expect(inner.getSource(initialInner)).toBeUndefined();
    }
    await expect(remotePlayer.play()).rejects.toThrow();

    const bundledLocal = wrapped.createPlayer(
      '/assets/tabletop-oak-move/1.mp3',
      'effect'
    );
    await bundledLocal.play();
    const localInner = inner.players()[1];
    expect(localInner).toBeDefined();
    if (localInner !== undefined) {
      expect(inner.getStatus(localInner).playing).toBe(true);
    }

    const bundledMusic = wrapped.createPlayer(
      'file:///app/assets/ambience-ocean/1.mp3',
      'music'
    );
    await bundledMusic.play();
    expect(kindsSeen).toEqual(['speech', 'effect', 'music']);

    bundledLocal.remove();
    bundledMusic.remove();
    remotePlayer.remove();
  });
});
