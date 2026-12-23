import { afterEach, expect, test } from 'bun:test';
import { wallWebShareLink } from '@pkgs/device-client-ts/wall-web-device';

const originalShare = Object.getOwnPropertyDescriptor(
  globalThis.navigator,
  'share'
);

afterEach(() => {
  if (originalShare === undefined) {
    Reflect.deleteProperty(globalThis.navigator, 'share');
  } else {
    Object.defineProperty(globalThis.navigator, 'share', originalShare);
  }
});

test('wallWebShareLink returns undefined when navigator.share is absent', () => {
  Reflect.deleteProperty(globalThis.navigator, 'share');
  expect(wallWebShareLink(() => 'https://example.test')).toBeUndefined();
});

test('wallWebShareLink forwards resolved url, title, and text to navigator.share', async () => {
  const calls: unknown[] = [];
  Object.defineProperty(globalThis.navigator, 'share', {
    configurable: true,
    value: (data: unknown) => {
      calls.push(data);
      return Promise.resolve();
    },
  });
  const shareLink = wallWebShareLink(() => 'https://example.test');
  expect(shareLink).toBeDefined();
  await shareLink?.('/space/123', {
    title: 'Friday game night',
    text: 'Join Friday game night',
  });
  expect(calls).toEqual([
    {
      url: 'https://example.test/space/123',
      title: 'Friday game night',
      text: 'Join Friday game night',
    },
  ]);
});

test('wallWebShareLink treats user AbortError cancellation as a clean no-op', async () => {
  Object.defineProperty(globalThis.navigator, 'share', {
    configurable: true,
    value: () =>
      Promise.reject(new DOMException('Share canceled', 'AbortError')),
  });
  const shareLink = wallWebShareLink(() => 'https://example.test');
  await expect(shareLink?.('/space/123')).resolves.toBeUndefined();
});

test('wallWebShareLink propagates non-abort share errors', async () => {
  Object.defineProperty(globalThis.navigator, 'share', {
    configurable: true,
    value: () => Promise.reject(new Error('Share failed')),
  });
  const shareLink = wallWebShareLink(() => 'https://example.test');
  await expect(shareLink?.('/space/123')).rejects.toThrow('Share failed');
});
