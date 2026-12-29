// @io-wall-ok platform

import type { AudioContextLike } from './web-audio-buffer-backend';

const AUDIO_CONTEXT_METHODS = [
  'resume',
  'createBufferSource',
  'createGain',
  'decodeAudioData',
] as const;

function hasMethods(value: object, names: readonly string[]): boolean {
  return names.every(
    (name) => name in value && typeof Reflect.get(value, name) === 'function'
  );
}

function isAudioContextLike(value: unknown): value is AudioContextLike {
  if (typeof value !== 'object' || value === null) return false;
  return (
    'state' in value &&
    'currentTime' in value &&
    'destination' in value &&
    hasMethods(value, AUDIO_CONTEXT_METHODS)
  );
}

export function createPageContext(): AudioContextLike | null {
  const scope: {
    readonly AudioContext?: unknown;
    readonly webkitAudioContext?: unknown;
  } = globalThis;
  const Ctor = scope.AudioContext ?? scope.webkitAudioContext;
  if (typeof Ctor !== 'function') return null;
  const instance: unknown = Reflect.construct(Ctor, []);
  return isAudioContextLike(instance) ? instance : null;
}

export type StartTimers = {
  readonly setTimeout: (run: () => void, ms: number) => unknown;
  readonly clearTimeout: (handle: unknown) => void;
};

const LONGEST_START_MS = 500;

function choosesItsOutput(context: unknown): boolean {
  return (
    typeof context === 'function' &&
    Reflect.has(Object(context.prototype), 'setSinkId')
  );
}

function outputDevices(): Pick<MediaDevices, 'enumerateDevices'> | null {
  const scope: { readonly AudioContext?: unknown } = globalThis;
  if (!choosesItsOutput(scope.AudioContext)) return null;
  const page: { readonly mediaDevices?: MediaDevices } = navigator;
  return page.mediaDevices ?? null;
}

export function startSoundSystem(timers: StartTimers): Promise<void> {
  const devices = outputDevices();
  if (devices === null) return Promise.resolve();
  return new Promise((resolve) => {
    const late = timers.setTimeout(() => resolve(), LONGEST_START_MS);
    const started = (): void => {
      timers.clearTimeout(late);
      resolve();
    };
    devices.enumerateDevices().then(started, started);
  });
}
