// @io-wall-ok platform
import { assert } from '@platform/assert-shared/singleton';

type ChannelBuffer = {
  readonly sampleRate: number;
  readonly length: number;
  readonly getChannelData: (channel: number) => Float32Array;
};

type DecodeContext = {
  readonly decodeAudioData: (
    data: ArrayBuffer,
    onDecoded?: (buffer: ChannelBuffer) => void,
    onError?: (error: unknown) => void
  ) => unknown;
  readonly close?: () => Promise<void> | void;
};

const DEFAULT_SAMPLES_PER_SECOND = 25;
const NOISE_FLOOR = 0.06;

function isDecodeContext(value: unknown): value is DecodeContext {
  if (typeof value !== 'object' || value === null) return false;
  return typeof Reflect.get(value, 'decodeAudioData') === 'function';
}

function constructContext(
  ctor: unknown,
  args: readonly unknown[]
): DecodeContext | null {
  if (typeof ctor !== 'function') return null;
  try {
    const instance: unknown = Reflect.construct(ctor, args);
    return isDecodeContext(instance) ? instance : null;
  } catch {
    return null;
  }
}

function createDecodeContext(): DecodeContext | null {
  return (
    constructContext(globalThis.OfflineAudioContext, [1, 1, 44100]) ??
    constructContext(globalThis.AudioContext, [])
  );
}

function decodeAudio(
  context: DecodeContext,
  bytes: ArrayBuffer
): Promise<ChannelBuffer> {
  return new Promise((resolve, reject) => {
    try {
      const result = context.decodeAudioData(bytes, resolve, reject);
      if (result instanceof Promise) result.then(resolve, reject);
    } catch (error: unknown) {
      reject(error);
    }
  });
}

function smoothAndNormalize(levels: number[], peak: number): readonly number[] {
  if (peak <= 0) return levels.fill(0);
  assert.positive(peak, 'normalization requires a positive peak');
  const gain = 1 / peak;
  const range = 1 - NOISE_FLOOR;
  assert.positive(range, 'speech envelope noise floor span must be positive');
  const scale = 1 / range;
  const normalize = (value: number) => {
    const scaled = value * gain;
    return scaled <= NOISE_FLOOR
      ? 0
      : Math.min(1, (scaled - NOISE_FLOOR) * scale);
  };

  let current = normalize(levels[0] ?? 0);
  let previous = current;
  for (let index = 0; index < levels.length; index++) {
    const next =
      index + 1 < levels.length ? normalize(levels[index + 1] ?? 0) : current;
    levels[index] =
      Math.round(((previous + current * 2 + next) / 4) * 1000) / 1000;
    previous = current;
    current = next;
  }
  return levels;
}

export function computeRmsEnvelope(
  channel: Float32Array,
  sampleRate: number,
  samplesPerSecond = DEFAULT_SAMPLES_PER_SECOND
): readonly number[] {
  if (channel.length === 0 || sampleRate <= 0 || samplesPerSecond <= 0)
    return [];
  const step = Math.max(1, Math.floor(sampleRate / samplesPerSecond));
  const frameCount = Math.ceil(channel.length / step);
  const raw: number[] = [];
  let peak = 0;
  for (let frame = 0; frame < frameCount; frame += 1) {
    const start = frame * step;
    const end = Math.min(channel.length, start + step);
    let sumSq = 0;
    for (let i = start; i < end; i += 1) {
      const sample = channel[i] ?? 0;
      sumSq += sample * sample;
    }
    const rms = Math.sqrt(sumSq / Math.max(1, end - start));
    if (rms > peak) peak = rms;
    raw.push(rms);
  }
  return smoothAndNormalize(raw, peak);
}

export async function extractSpeechEnvelope(
  bytes: ArrayBuffer,
  samplesPerSecond = DEFAULT_SAMPLES_PER_SECOND
): Promise<readonly number[] | null> {
  if (bytes.byteLength === 0) return null;
  const context = createDecodeContext();
  if (!context) return null;
  try {
    const decoded = await decodeAudio(context, bytes.slice(0));
    if (decoded.length <= 0 || decoded.sampleRate <= 0) return null;
    return computeRmsEnvelope(
      decoded.getChannelData(0),
      decoded.sampleRate,
      samplesPerSecond
    );
  } catch {
    return null;
  } finally {
    void Promise.resolve(context.close?.()).catch(() => undefined);
  }
}
