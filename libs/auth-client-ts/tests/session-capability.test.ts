import { describe, expect, test } from 'bun:test';
import {
  resolveHasAuthSession,
  SessionCapabilityStore,
} from '@libs/auth-shared-ts/session-capability';
import type { SecureStorage } from '@pkgs/secure-storage-root-shared-ts/interface';
import { createSecureStorageStore } from '@pkgs/secure-storage-root-shared-ts/secure-storage-store';

class InMemorySecureStorage implements SecureStorage {
  private readonly map = new Map<string, string>();
  getItem(key: string): Promise<string | null> {
    return new Promise<string | null>((resolve) => {
      resolve(this.map.get(key) ?? null);
    });
  }
  setItem(key: string, value: string): Promise<void> {
    return new Promise<void>((resolve) => {
      this.map.set(key, value);

      resolve();
    });
  }
  deleteItem(key: string): Promise<void> {
    return new Promise<void>((resolve) => {
      this.map.delete(key);

      resolve();
    });
  }
}

describe('resolveHasAuthSession', () => {
  test('false when storage is not hydrated', () => {
    expect(
      resolveHasAuthSession({
        storageHydrated: false,
        sessionToken: 'tok',
      })
    ).toBe(false);
  });

  test('false when hydrated but token missing', () => {
    expect(
      resolveHasAuthSession({
        storageHydrated: true,
        sessionToken: null,
      })
    ).toBe(false);
    expect(
      resolveHasAuthSession({
        storageHydrated: true,
        sessionToken: '',
      })
    ).toBe(false);
  });

  test('true when hydrated with non-empty token', () => {
    expect(
      resolveHasAuthSession({
        storageHydrated: true,
        sessionToken: 'tok',
      })
    ).toBe(true);
  });
});

describe('SessionCapabilityStore write / clear', () => {
  test('persists and clears token, expiry, and external user id', async () => {
    const store = createSecureStorageStore(new InMemorySecureStorage());
    const session = new SessionCapabilityStore(store);
    await session.write({
      token: 'tok',
      expiresAt: '2099-01-01T00:00:00.000Z',
      externalUserId: 'ext-1',
    });
    expect(session.read()).toEqual({
      token: 'tok',
      expiresAt: '2099-01-01T00:00:00.000Z',
      externalUserId: 'ext-1',
    });
    await session.clear();
    expect(session.read()).toBeNull();
  });
});
