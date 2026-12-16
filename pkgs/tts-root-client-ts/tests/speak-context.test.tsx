import { expect, test } from 'bun:test';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { HttpClientProvider } from '@pkgs/http-client-client-ts/solid';
import { ObjectStoreProvider } from '@pkgs/object-store-root-client-ts/solid';
import { ObjectStoreImplInMemory } from '@pkgs/object-store-root-shared-ts/impl-in-memory';
import { ObjectStorePrefix } from '@pkgs/object-store-root-shared-ts/prefixes';
import { AudioPlaybackProvider } from '@pkgs/sounds-client-ts/solid';
import { createInMemoryAudioPlaybackPort } from '@pkgs/sounds-shared-ts/in-memory-audio-playback-port';
import type {
  AudioPlaybackPort,
  AudioPlayerHandle,
} from '@pkgs/sounds-shared-ts/ports';
import type { SpeakArgs, SpeakResult } from '@pkgs/tts-root-client-ts/solid';
import {
  createSpeak,
  TtsProvider,
  useTts,
} from '@pkgs/tts-root-client-ts/solid';
import {
  companionRecordings,
  companionScript,
} from '@pkgs/tts-root-shared-ts/companion-script';
import { ttsCacheKey } from '@pkgs/tts-root-shared-ts/tts-cache-key';
import {
  DEFAULT_TTS_VOICE,
  ttsProviderIdForVoice,
} from '@pkgs/tts-root-shared-ts/tts-voice';
import {
  BrowserOpening,
  OpeningContent,
} from '@pkgs/ui-shell-client-ts/opening';
import { render } from '@solidjs/testing-library';
import {
  type Accessor,
  createEffect,
  createSignal,
  flush,
  type ParentProps,
  Show,
} from 'solid-js';

async function drain(): Promise<void> {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

function Companion(props: { readonly args: Accessor<SpeakArgs> }) {
  createSpeak(props.args);
  return null;
}

function mountCompanion(
  args: Accessor<SpeakArgs>,
  store: ObjectStoreImplInMemory,
  audio: ReturnType<typeof createInMemoryAudioPlaybackPort>
) {
  return render(() => (
    <HttpClientProvider
      value={{
        fetch: async () => {
          throw new Error('cache must satisfy speech');
        },
      }}
    >
      <ObjectStoreProvider value={store}>
        <AudioPlaybackProvider value={audio}>
          <TtsProvider apiUrl="https://example.test">
            <Companion args={args} />
          </TtsProvider>
        </AudioPlaybackProvider>
      </ObjectStoreProvider>
    </HttpClientProvider>
  ));
}

function firstPlayerIsPlaying(
  audio: ReturnType<typeof createInMemoryAudioPlaybackPort>
): boolean {
  const player = present(audio.players()[0], 'audio.players()[0]');
  return audio.getStatus(player).playing;
}

// regression: tts-identical-input-cancels-speech
test('an unchanged observation keeps its pending speech, while a new context cancels it', async () => {
  const store = new ObjectStoreImplInMemory();
  const audio = createInMemoryAudioPlaybackPort();
  const voice = DEFAULT_TTS_VOICE;
  const text = 'Find the solution.';
  const key = await ttsCacheKey({
    providerId: ttsProviderIdForVoice(voice),
    voice,
    text,
    format: 'mp3',
  });
  await store.put(
    `${ObjectStorePrefix.ttsAudio}${key}`,
    new Uint8Array([1]),
    'audio/mpeg'
  );
  const pending = Promise.withResolvers<string>();
  const started = Promise.withResolvers<void>();
  store.getUri = () => {
    started.resolve();
    return pending.promise;
  };
  const [args, setArgs] = createSignal({
    text,
    contextKey: 'puzzle-a',
    enabled: true,
  });
  const mounted = mountCompanion(args, store, audio);
  await started.promise;
  setArgs({ text, contextKey: 'puzzle-a', enabled: true });
  pending.resolve('first.mp3');
  await drain();
  expect(audio.players()).toHaveLength(1);
  expect(firstPlayerIsPlaying(audio)).toBe(true);
  const next = Promise.withResolvers<string>();
  const nextStarted = Promise.withResolvers<void>();
  store.getUri = () => {
    nextStarted.resolve();
    return next.promise;
  };
  setArgs({ text, contextKey: 'puzzle-b', enabled: true });
  await nextStarted.promise;
  expect(firstPlayerIsPlaying(audio)).toBe(false);
  setArgs({ text, contextKey: 'puzzle-b', enabled: false });
  next.resolve('stale.mp3');
  await drain();
  expect(firstPlayerIsPlaying(audio)).toBe(false);
  mounted.unmount();
});

const SPOKEN = 'Find the solution.';

async function cacheSpoken(store: ObjectStoreImplInMemory): Promise<void> {
  const voice = DEFAULT_TTS_VOICE;
  const key = await ttsCacheKey({
    providerId: ttsProviderIdForVoice(voice),
    voice,
    text: SPOKEN,
    format: 'mp3',
  });
  await store.put(
    `${ObjectStorePrefix.ttsAudio}${key}`,
    new Uint8Array([1]),
    'audio/mpeg'
  );
}

function withPlayers(
  inner: AudioPlaybackPort,
  adjust: (player: AudioPlayerHandle) => void
): AudioPlaybackPort {
  return {
    ...inner,
    createPlayer: (...args) => {
      const player = inner.createPlayer(...args);
      adjust(player);
      return player;
    },
  };
}

function mountSpeech(store: ObjectStoreImplInMemory, audio: AudioPlaybackPort) {
  const box: { speech?: SpeakResult } = {};
  function Probe() {
    box.speech = createSpeak(() => ({ text: SPOKEN, enabled: true }));
    return null;
  }
  const mounted = render(() => (
    <HttpClientProvider
      value={{
        fetch: async () => {
          throw new Error('cache must satisfy speech');
        },
      }}
    >
      <ObjectStoreProvider value={store}>
        <AudioPlaybackProvider value={audio}>
          <TtsProvider apiUrl="https://example.test">
            <Probe />
          </TtsProvider>
        </AudioPlaybackProvider>
      </ObjectStoreProvider>
    </HttpClientProvider>
  ));
  return { mounted, speech: () => present(box.speech, 'speech') };
}

// regression: tts-loading-stuck-when-playback-never-starts
test('speech stops loading when the browser refuses to start the audio', async () => {
  const store = new ObjectStoreImplInMemory();
  await cacheSpoken(store);
  const refused = Promise.withResolvers<void>();
  const audio = withPlayers(createInMemoryAudioPlaybackPort(), (player) => {
    player.play = () => {
      refused.resolve();
      throw Object.assign(new Error('blocked'), { name: 'NotAllowedError' });
    };
  });
  const { mounted, speech } = mountSpeech(store, audio);
  await refused.promise;
  await drain();
  expect(speech().isLoading()).toBe(false);
  mounted.unmount();
});

test('speech keeps loading until playback starts, then reports its length', async () => {
  const store = new ObjectStoreImplInMemory();
  await cacheSpoken(store);
  const sought = Promise.withResolvers<void>();
  const seeking = Promise.withResolvers<void>();
  const played = Promise.withResolvers<void>();
  const audio = withPlayers(createInMemoryAudioPlaybackPort(), (player) => {
    const seek = player.seekTo.bind(player);
    const play = player.play.bind(player);
    player.seekTo = async (seconds) => {
      sought.resolve();
      await seeking.promise;
      await seek(seconds);
    };
    player.play = () => {
      play();
      played.resolve();
    };
  });
  const { mounted, speech } = mountSpeech(store, audio);
  await sought.promise;
  await drain();
  expect(speech().isLoading()).toBe(true);
  seeking.resolve();
  await played.promise;
  await drain();
  expect(speech().durationMs()).toBe(1000);
  expect(speech().isLoading()).toBe(false);
  mounted.unmount();
});

test('preloading never starts playback and early cues cannot arrive late', async () => {
  const audio = createInMemoryAudioPlaybackPort();
  const store = new ObjectStoreImplInMemory();
  const pending = Promise.withResolvers<void>();
  const firstBatch = Promise.withResolvers<void>();
  const loaded = Promise.withResolvers<void>();
  const count = Object.values(companionScript).flat().length;
  let requests = 0;
  let cached = 0;
  const put = store.put.bind(store);
  store.put = async (key, bytes, type) => {
    await put(key, bytes, type);
    if (type === 'audio/mpeg' && ++cached === count) loaded.resolve();
  };
  let opened = 0;
  const getUri = store.getUri.bind(store);
  store.getUri = (key) => {
    opened++;
    return getUri(key);
  };
  const [args, setArgs] = createSignal<SpeakArgs>({ text: '', enabled: false });
  const mounted = render(() => (
    <HttpClientProvider
      value={{
        fetch: async () => {
          requests++;
          if (requests === 4) firstBatch.resolve();
          await pending.promise;
          return new Response('audio', {
            headers: { 'Content-Type': 'audio/mpeg' },
          });
        },
      }}
    >
      <ObjectStoreProvider value={store}>
        <AudioPlaybackProvider value={audio}>
          <TtsProvider apiUrl="https://example.test" preloadCompanion>
            <Companion args={args} />
          </TtsProvider>
        </AudioPlaybackProvider>
      </ObjectStoreProvider>
    </HttpClientProvider>
  ));
  setArgs({ text: companionScript.start[0], contextKey: 'early' });
  await firstBatch.promise;
  await drain();
  expect(requests).toBe(4);
  pending.resolve();
  await loaded.promise;
  await drain();
  expect(requests).toBe(count);
  expect(opened).toBe(0);
  expect(audio.players()).toHaveLength(0);
  setArgs({ text: companionScript.start[0], contextKey: 'new game' });
  await drain();
  expect(firstPlayerIsPlaying(audio)).toBe(true);
  expect(requests).toBe(count);
  expect(opened).toBe(1);
  mounted.unmount();
});

test('normalizes typographic apostrophes when matching cached speech clips', async () => {
  const store = new ObjectStoreImplInMemory();
  const audio = createInMemoryAudioPlaybackPort();
  const voice = DEFAULT_TTS_VOICE;
  const key = await ttsCacheKey({
    providerId: ttsProviderIdForVoice(voice),
    voice,
    text: "You're in great shape.",
    format: 'mp3',
  });
  await store.put(
    `${ObjectStorePrefix.ttsAudio}${key}`,
    new Uint8Array([1, 2, 3]),
    'audio/mpeg'
  );
  const started = Promise.withResolvers<void>();
  const getUri = store.getUri.bind(store);
  store.getUri = async (cacheKey) => {
    const uri = await getUri(cacheKey);
    started.resolve();
    return uri;
  };
  const [args] = createSignal<SpeakArgs>({
    text: 'You’re in great shape.',
    contextKey: 'curly-apostrophe',
    enabled: true,
  });
  const mounted = mountCompanion(args, store, audio);
  await started.promise;
  await drain();
  expect(audio.players()).toHaveLength(1);
  expect(firstPlayerIsPlaying(audio)).toBe(true);
  mounted.unmount();
});

function CacheProbe(props: { readonly onSaved: () => void }) {
  const tts = useTts();
  createEffect(
    () => tts.progress()?.saved ?? 0,
    (saved) => {
      if (saved > 0) props.onSaved();
    }
  );
  return null;
}

function heldStartup() {
  const shell = document.createElement('div');
  shell.dataset['startupShell'] = '';
  const root = document.createElement('div');
  document.body.append(shell, root);
  const time = createHarnessClock();
  const [ready, setReady] = createSignal(false);
  function Opening(props: ParentProps) {
    return (
      <BrowserOpening
        root={root}
        timers={time.timers}
        frames={{ request: () => 0 }}
      >
        <Show when={ready()}>
          <OpeningContent>Spaces</OpeningContent>
        </Show>
        {props.children}
      </BrowserOpening>
    );
  }
  return {
    Opening,
    reveal: async () => {
      setReady(true);
      for (let i = 0; i < 4; i++) {
        flush();
        time.clock.advance(500);
        await settle();
      }
    },
    remove: () => {
      shell.remove();
      root.remove();
    },
  };
}

async function settle(): Promise<void> {
  for (let i = 0; i < 20; i++) {
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
}

async function cacheCue(store: ObjectStoreImplInMemory, text: string) {
  const key = await ttsCacheKey({
    providerId: ttsProviderIdForVoice(DEFAULT_TTS_VOICE),
    voice: DEFAULT_TTS_VOICE,
    text,
    format: 'mp3',
  });
  await store.put(
    `${ObjectStorePrefix.ttsAudio}${key}`,
    new Uint8Array([1]),
    'audio/mpeg'
  );
}

async function mountOpeningApp() {
  const store = new ObjectStoreImplInMemory();
  const audio = createInMemoryAudioPlaybackPort();
  const onDevice = present([...companionRecordings()].at(-1), 'last cue');
  await cacheCue(store, onDevice);
  const startup = heldStartup();
  const scanned = Promise.withResolvers<void>();
  let requests = 0;
  const fetch = async () => {
    requests += 1;
    return new Response('audio', {
      headers: { 'Content-Type': 'audio/mpeg' },
    });
  };
  const [args, setArgs] = createSignal<SpeakArgs>({ text: '', enabled: false });
  const mounted = render(() => (
    <startup.Opening>
      <HttpClientProvider value={{ fetch }}>
        <ObjectStoreProvider value={store}>
          <AudioPlaybackProvider value={audio}>
            <TtsProvider apiUrl="https://example.test" preloadCompanion>
              <CacheProbe onSaved={scanned.resolve} />
              <Companion args={args} />
            </TtsProvider>
          </AudioPlaybackProvider>
        </ObjectStoreProvider>
      </HttpClientProvider>
    </startup.Opening>
  ));
  await scanned.promise;
  await settle();
  return {
    audio,
    requests: () => requests,
    cueOnDevice: () => setArgs({ text: onDevice, contextKey: 'opening' }),
    reveal: startup.reveal,
    unmount: () => {
      mounted.unmount();
      startup.remove();
    },
  };
}

test('voice lines wait for the first screen, while cached ones already play', async () => {
  const app = await mountOpeningApp();
  app.cueOnDevice();
  await settle();
  expect(firstPlayerIsPlaying(app.audio)).toBe(true);
  expect(app.requests()).toBe(0);
  await app.reveal();
  expect(app.requests()).toBeGreaterThan(0);
  app.unmount();
});

test('leaving before the first screen downloads no voice lines', async () => {
  const app = await mountOpeningApp();
  app.unmount();
  await app.reveal();
  expect(app.requests()).toBe(0);
});
