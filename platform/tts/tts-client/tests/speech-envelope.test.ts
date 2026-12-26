import { afterEach, expect, test } from 'bun:test';
import {
  computeRmsEnvelope,
  extractSpeechEnvelope,
} from '@platform/tts-client/speech-envelope';

const originalOffline = Object.getOwnPropertyDescriptor(
  globalThis,
  'OfflineAudioContext'
);
const originalAudio = Object.getOwnPropertyDescriptor(
  globalThis,
  'AudioContext'
);
const originalWebkit = Object.getOwnPropertyDescriptor(
  globalThis,
  'webkitAudioContext'
);

function restoreProp(name: string, descriptor: PropertyDescriptor | undefined) {
  if (descriptor) {
    Reflect.defineProperty(globalThis, name, descriptor);
    return;
  }
  Reflect.deleteProperty(globalThis, name);
}

afterEach(() => {
  restoreProp('OfflineAudioContext', originalOffline);
  restoreProp('AudioContext', originalAudio);
  restoreProp('webkitAudioContext', originalWebkit);
});

test('computeRmsEnvelope returns empty array for invalid inputs', () => {
  expect(computeRmsEnvelope(new Float32Array(0), 44_100)).toEqual([]);
  expect(computeRmsEnvelope(new Float32Array([0.5, 0.5]), 0)).toEqual([]);
  expect(computeRmsEnvelope(new Float32Array([0.5, 0.5]), 44_100, 0)).toEqual(
    []
  );
});

test('computeRmsEnvelope normalizes peaks, smooths adjacent windows, and gates quiet noise', () => {
  const sampleRate = 100;
  const samplesPerSecond = 10;
  const channel = new Float32Array(40);
  channel.fill(0.02, 0, 10);
  channel.fill(1.0, 10, 20);
  channel.fill(0.5, 20, 30);
  channel.fill(0.0, 30, 40);

  const envelope = computeRmsEnvelope(channel, sampleRate, samplesPerSecond);
  expect(envelope).toHaveLength(4);
  expect(envelope[0]).toBeGreaterThan(0);
  expect(envelope[1]).toBeGreaterThan(envelope[0] ?? 0);
  expect(envelope[1]).toBeGreaterThan(envelope[2] ?? 0);
  expect(envelope[3]).toBeLessThan(envelope[2] ?? 1);
  for (const level of envelope) {
    expect(level).toBeGreaterThanOrEqual(0);
    expect(level).toBeLessThanOrEqual(1);
  }
});

test('extractSpeechEnvelope returns null when audio bytes are empty or no decoder exists', async () => {
  Reflect.deleteProperty(globalThis, 'OfflineAudioContext');
  Reflect.deleteProperty(globalThis, 'AudioContext');
  Reflect.deleteProperty(globalThis, 'webkitAudioContext');

  expect(await extractSpeechEnvelope(new ArrayBuffer(0))).toBeNull();
  expect(await extractSpeechEnvelope(new ArrayBuffer(16))).toBeNull();
});

test('extractSpeechEnvelope decodes audio via OfflineAudioContext and closes gracefully', async () => {
  let closed = false;
  let passedBytes = 0;
  class MockOfflineAudioContext {
    decodeAudioData(bytes: ArrayBuffer) {
      passedBytes = bytes.byteLength;
      const samples = new Float32Array(100);
      samples.fill(0.8, 25, 75);
      return Promise.resolve({
        sampleRate: 100,
        length: samples.length,
        getChannelData: () => samples,
      });
    }
    close() {
      closed = true;
      return Promise.resolve();
    }
  }
  Reflect.defineProperty(globalThis, 'OfflineAudioContext', {
    configurable: true,
    writable: true,
    value: MockOfflineAudioContext,
  });

  const envelope = await extractSpeechEnvelope(new ArrayBuffer(32), 10);
  expect(passedBytes).toBe(32);
  expect(closed).toBe(true);
  expect(envelope).not.toBeNull();
  expect(envelope?.length).toBe(10);
});

test('RMS smoothing keeps the original neighbours and partial final window', () => {
  const samples = new Float32Array([1, -1, 0, 0, 1]);
  expect(computeRmsEnvelope(samples, 50)).toEqual([0.75, 0.5, 0.75]);
  expect(samples).toEqual(new Float32Array([1, -1, 0, 0, 1]));
  expect(computeRmsEnvelope(new Float32Array([1]), 50)).toEqual([1]);
  expect(computeRmsEnvelope(new Float32Array(3), 50)).toEqual([0, 0]);
});
