import { expect, test } from 'bun:test';
import { webStorageArea } from '@platform/browser-client/web-storage-area';
import { webTabLocks } from '@platform/browser-client/web-tab-locks';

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
    const area = webStorageArea(() => offered);
    expect(area.isAvailable()).toBe(false);
    expect(() => area.set('key', 'value')).toThrow('no storage');
  }
);
