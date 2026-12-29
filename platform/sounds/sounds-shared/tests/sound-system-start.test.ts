import { afterEach, expect, test } from 'bun:test';
import { openWebAudioPlaybackPort } from '@platform/sounds-shared/web-audio-playback-port';

const restore: (() => void)[] = [];

afterEach(() => {
  for (const undo of restore.splice(0)) undo();
});

function replace(target: object, name: string, value: unknown): void {
  const original = Object.getOwnPropertyDescriptor(target, name);
  Object.defineProperty(target, name, { configurable: true, value });
  restore.push(() => {
    if (original) Object.defineProperty(target, name, original);
    else Reflect.deleteProperty(target, name);
  });
}

type Answer = 'later' | 'refused';

function browser(args: { readonly choosesOutput: boolean; answer?: Answer }) {
  let opened = 0;
  let asked = 0;
  let answer = (): void => undefined;
  function AudioContext(): object {
    opened += 1;
    return {};
  }
  if (args.choosesOutput)
    Object.assign(AudioContext.prototype, { setSinkId: () => undefined });
  replace(globalThis, 'AudioContext', AudioContext);
  replace(navigator, 'mediaDevices', {
    enumerateDevices: () => {
      asked += 1;
      if (args.answer === 'refused')
        return Promise.reject(new Error('not allowed here'));
      return new Promise<void>((resolve) => {
        answer = resolve;
      });
    },
  });
  return { opened: () => opened, asked: () => asked, answer: () => answer() };
}

function openPort() {
  const gestures = new EventTarget();
  const waits: { run: () => void; ms: number }[] = [];
  let ready = false;
  const port = openWebAudioPlaybackPort({
    fetch: () => Promise.reject(new Error('nothing is loaded')),
    now: () => 0,
    gestures,
    timers: {
      setTimeout: (run, ms) => waits.push({ run, ms }),
      clearTimeout: (handle) => {
        waits.splice(Number(handle) - 1, 1);
      },
    },
  }).then(() => {
    ready = true;
  });
  return {
    port,
    waits,
    ready: () => ready,
    press: () => gestures.dispatchEvent(new Event('pointerup')),
  };
}

// regression: first-sound-stops-the-page
test('no audio context is created before the sound system behind it runs', async () => {
  const chrome = browser({ choosesOutput: true });
  const sound = openPort();
  sound.press();
  await Promise.resolve();
  expect([chrome.asked(), chrome.opened(), sound.ready()]).toEqual([
    1,
    0,
    false,
  ]);
  chrome.answer();
  await sound.port;
  expect(sound.waits).toEqual([]);
  sound.press();
  expect(chrome.opened()).toBe(1);
});

test('a sound system that never answers holds the first sound for half a second', async () => {
  browser({ choosesOutput: true });
  const sound = openPort();
  expect(sound.waits.map((wait) => wait.ms)).toEqual([500]);
  sound.waits[0]?.run();
  await sound.port;
  expect(sound.ready()).toBe(true);
});

test('a refused list of devices does not cost the sound', async () => {
  const chrome = browser({ choosesOutput: true, answer: 'refused' });
  const sound = openPort();
  await sound.port;
  sound.press();
  expect(chrome.opened()).toBe(1);
});

test('a browser whose contexts cannot choose an output is never asked for its devices', async () => {
  const safari = browser({ choosesOutput: false });
  const sound = openPort();
  await sound.port;
  sound.press();
  expect([safari.asked(), safari.opened()]).toEqual([0, 1]);
});
