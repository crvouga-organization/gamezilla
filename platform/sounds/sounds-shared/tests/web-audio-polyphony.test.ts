import { describe, expect, test } from 'bun:test';
import { createSoundEngine } from '../src/sound-engine';
import { sounds } from '../src/sounds.generated';
import type {
  AudioBufferLike,
  AudioContextLike,
  AudioSourceNodeLike,
} from '../src/web-audio-buffer-backend';
import { createWebAudioPlaybackPort } from '../src/web-audio-playback-port';

async function settle(): Promise<void> {
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
}

type RampCall = { readonly target: number; readonly endTime: number };

function createFakeGainNode(rampCalls: RampCall[]) {
  let current = 1;
  return {
    gain: {
      get value() {
        return current;
      },
      set value(next: number) {
        current = next;
      },
      cancelScheduledValues: () => undefined,
      setValueAtTime: (val: number) => {
        current = val;
      },
      linearRampToValueAtTime: (target: number, endTime: number) => {
        current = target;
        rampCalls.push({ target, endTime });
      },
    },
    connect: () => undefined,
    disconnect: () => undefined,
  };
}

function createFakeAudioContext() {
  const sources: Array<AudioSourceNodeLike & { stopped: boolean }> = [];
  const rampCalls: RampCall[] = [];
  const gains: ReturnType<typeof createFakeGainNode>[] = [];
  const stats = { decodeCount: 0, suspended: 0, resumed: 0 };
  let ctxState = 'running';

  const context: AudioContextLike = {
    get state() {
      return ctxState;
    },
    currentTime: 1,
    destination: {},
    async resume() {
      stats.resumed += 1;
      ctxState = 'running';
    },
    async suspend() {
      stats.suspended += 1;
      ctxState = 'suspended';
    },
    createGain() {
      const node = createFakeGainNode(rampCalls);
      gains.push(node);
      return node;
    },
    createBufferSource() {
      const src: AudioSourceNodeLike & { stopped: boolean } = {
        buffer: null,
        loop: false,
        onended: null,
        stopped: false,
        connect: () => undefined,
        disconnect: () => undefined,
        start() {
          sources.push(src);
        },
        stop() {
          src.stopped = true;
        },
      };
      return src;
    },
    decodeAudioData(_data, onDecoded) {
      stats.decodeCount += 1;
      const buf: AudioBufferLike = { duration: 0.25 };
      onDecoded(buf);
    },
  };

  return { context, sources, gains, rampCalls, stats };
}

test('muting gameplay while a cue loads discards it even when sound returns before decoding', async () => {
  const fake = createFakeAudioContext();
  const loading = Promise.withResolvers<Response>();
  let muted = false;
  let now = 0;
  const port = createWebAudioPlaybackPort({
    context: fake.context,
    now: () => now,
    fetch: () => loading.promise,
  });
  const engine = createSoundEngine({
    audio: port,
    effectsMuted: () => muted,
    now: () => now,
  });
  engine.playEvent('game.move');
  await settle();
  muted = true;
  engine.syncEffects();
  muted = false;
  engine.syncEffects();
  loading.resolve(new Response(new Uint8Array([0])));
  await settle();
  expect(fake.sources).toHaveLength(0);
  now += 1000;
  engine.playEvent('game.move');
  await settle();
  expect(fake.sources).toHaveLength(1);
  engine.dispose();
});

describe('responsive polyphonic Web Audio playback', () => {
  test('a quiet effect starts at its requested gain and restarts only once per press', async () => {
    const fake = createFakeAudioContext();
    const port = createWebAudioPlaybackPort({
      context: fake.context,
      now: () => 0,
      fetch: async () => new Response(new Uint8Array([0])),
    });
    const engine = createSoundEngine({ audio: port, masterVolume: () => 0.1 });
    engine.play('ui.switch.soft');
    await settle();
    expect(fake.sources).toHaveLength(1);
    expect(fake.gains[0]?.gain.value).toBeCloseTo(
      sounds.get('ui.switch.soft').gain * 0.01,
      6
    );
    expect(fake.rampCalls).toEqual([]);
    engine.play('ui.switch.soft');
    await settle();
    expect(fake.sources).toHaveLength(2);
    expect(fake.sources[0]?.stopped).toBe(true);
    expect(fake.rampCalls).toEqual([]);
    engine.dispose();
  });

  test('bounds 6-voice polyphony, reuses LRU decoded buffers, ramps gains, and suspends in background', async () => {
    const fake = createFakeAudioContext();
    let fetchCount = 0;
    const port = createWebAudioPlaybackPort({
      context: fake.context,
      now: () => 1000,
      maxEffectVoices: 6,
      fetch: async (url) => {
        fetchCount += 1;
        return new Response(new TextEncoder().encode(url));
      },
    });
    const players = Array.from({ length: 7 }, (_, i) =>
      port.createPlayer(`/assets/tabletop-oak-move/${String((i % 2) + 1)}.mp3`)
    );
    await settle();
    expect(fetchCount).toBe(2);
    expect(fake.stats.decodeCount).toBe(2);

    for (let i = 0; i < 6; i += 1) void players[i]?.play();
    expect(fake.sources.slice(0, 6).every((s) => !s.stopped)).toBe(true);

    void players[6]?.play();
    expect(fake.sources[0]?.stopped).toBe(true);
    expect(fake.sources[6]?.stopped).toBe(false);

    if (players[6] !== undefined) players[6].volume = 0.35;
    expect(fake.rampCalls.at(-1)?.target).toBe(0.35);

    port.setForeground?.(false);
    expect(fake.stats.suspended).toBe(1);
    port.setForeground?.(true);
    expect(fake.stats.resumed).toBe(1);
    for (const p of players) p.remove();
  });
});
