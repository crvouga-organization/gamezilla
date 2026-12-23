import { expect, test } from 'bun:test';
import { webStorageArea } from '@pkgs/browser-client-ts/web-storage-area';
import { webTabLocks } from '@pkgs/browser-client-ts/web-tab-locks';

function withLocks<T>(locks: unknown, work: () => T): T {
  const original = Object.getOwnPropertyDescriptor(navigator, 'locks');
  Object.defineProperty(navigator, 'locks', {
    configurable: true,
    value: locks,
  });
  try {
    return work();
  } finally {
    if (original) Object.defineProperty(navigator, 'locks', original);
    else Reflect.deleteProperty(navigator, 'locks');
  }
}

test.each([null, undefined])('a page whose locks are %p has none', (locks) => {
  expect(withLocks(locks, webTabLocks)).toBeNull();
});

test.each([null, undefined])(
  'a page whose storage is %p has none and refuses to keep anything',
  (offered) => {
    const reach = (): Storage | undefined => Reflect.get({ offered }, 'offered');
    const area = webStorageArea(reach);
    expect(area.isAvailable()).toBe(false);
    expect(() => area.set('key', 'value')).toThrow('no storage');
  }
);
