import { expect, test } from 'bun:test';
import { wallWebAudioPort } from '@product/app-root-client/wall-client-env';

test('wallWebAudioPort does not eagerly construct AudioContext on startup', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'AudioContext');
  let constructed = 0;
  Object.defineProperty(globalThis, 'AudioContext', {
    configurable: true,
    value: function AudioContext() {
      constructed += 1;
      return {};
    },
  });
  try {
    const port = wallWebAudioPort(() => Promise.reject(new Error('unused')));
    expect(port.prepareForInteraction).toBeUndefined();
    expect(constructed).toBe(0);
  } finally {
    if (original) Object.defineProperty(globalThis, 'AudioContext', original);
    else Reflect.deleteProperty(globalThis, 'AudioContext');
  }
});

test('a board cue waits for activation and uses the device silent switch when exposed', () => {
  const activation = { hasBeenActive: false };
  const audioSession = { type: 'auto' };
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { userActivation: activation, audioSession },
  });
  try {
    const port = wallWebAudioPort(() => Promise.reject(new Error('unused')));
    expect(port.canPlayCues?.()).toBe(false);
    activation.hasBeenActive = true;
    expect(port.canPlayCues?.()).toBe(true);
    expect(audioSession.type).toBe('ambient');
  } finally {
    if (previous) Object.defineProperty(globalThis, 'navigator', previous);
    else Reflect.deleteProperty(globalThis, 'navigator');
  }
});
