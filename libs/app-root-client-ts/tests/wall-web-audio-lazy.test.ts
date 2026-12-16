import { expect, test } from 'bun:test';
import { wallWebAudioPort } from '@libs/app-root-client-ts/wall-client-env';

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
