import { expect, test } from 'bun:test';
import { SIGN_IN_PENDING_KEY } from '@libs/auth-shared-ts/auth-storage-keys';
import {
  parseSignInPending,
  readSignInPendingSync,
  resolveSignInReturnHref,
  SIGN_IN_PENDING_TTL_MS,
  SignInPendingStore,
  sanitizeSignInReturnHref,
  signInReturnHrefFromPending,
} from '@libs/auth-shared-ts/sign-in-pending-parse';
import { assertProperty } from '@pkgs/property-shared-ts/assert-property';
import { createInMemorySecureStorage } from '@pkgs/secure-storage-root-shared-ts/impl-memory';
import { createSecureStorageStore } from '@pkgs/secure-storage-root-shared-ts/secure-storage-store';
import fc from 'fast-check';

test('return paths preserve local routes and avoid repeated authentication', () => {
  for (const path of [
    '/',
    '/profile',
    '/more/sound?a=1#part',
    '/search?q=two%20words',
  ]) {
    expect(sanitizeSignInReturnHref(path)).toBe(path);
  }
  for (const path of [
    'relative',
    '/%252fremote',
    '/test%0a',
    '/a%5cb',
    '/sso-callback#return',
    '//other.invalid',
    'https://other.invalid/',
    '/\\other.invalid',
    '/%2Fother.invalid',
    '/x/../sso-callback',
    '/sso-callback/',
    '/%73so-callback?x',
    '/bad%',
    '/a\nb',
  ]) {
    expect(sanitizeSignInReturnHref(path)).toBeUndefined();
    expect(
      signInReturnHrefFromPending({ startedAt: new Date(0), returnHref: path })
    ).toBe('/');
  }
});

test('accepted navigation stays on its original site', () => {
  assertProperty(
    'local redirect',
    fc.property(fc.string(), (value) => {
      const safe = sanitizeSignInReturnHref('/' + value);
      if (safe !== undefined) {
        const origin = 'https://app.invalid';
        expect(new URL(safe, origin).origin).toBe(origin);
        expect(sanitizeSignInReturnHref(safe)).toBe(safe);
      }
    })
  );
});

test('pending authentication has a bounded lifetime on either storage format', () => {
  const startedAt = new Date(10_000).toISOString();
  for (const value of [
    startedAt,
    JSON.stringify({ startedAt, returnHref: '/profile' }),
  ]) {
    for (const age of [
      -1,
      0,
      SIGN_IN_PENDING_TTL_MS,
      SIGN_IN_PENDING_TTL_MS + 1,
    ]) {
      const pending = parseSignInPending(value, () => 10_000 + age);
      expect(pending !== null).toBe(age >= 0 && age <= SIGN_IN_PENDING_TTL_MS);
    }
  }
});

test('ambiguous storage dates cannot be interpreted as a fresh login', () => {
  for (const startedAt of [
    '0',
    '1970-01-01',
    'January 1, 1970',
    'not-a-date',
    '1970-01-01T00:00:00.000+00:00',
  ]) {
    for (const raw of [startedAt, JSON.stringify({ startedAt })])
      expect(parseSignInPending(raw, () => 0)).toBeNull();
  }
  expect(parseSignInPending('{', () => 0)).toBeNull();
  expect(parseSignInPending('{}', () => 0)).toBeNull();
  expect(parseSignInPending(null, () => 0)).toBeNull();
});

test('a saved return route survives reopening, expires on schedule, and is removed on completion', async () => {
  const storage = createInMemorySecureStorage();
  const pending = new SignInPendingStore(createSecureStorageStore(storage));
  const now = () => 1000;
  const href = '/games?sort=recent#saved';
  expect(resolveSignInReturnHref('  ' + href + '  ')).toBe(href);
  await pending.mark(now, { returnHref: '  ' + href + '  ' });
  const reopened = createSecureStorageStore(storage);
  const reader = { getItem: (key: string) => reopened.peekValue(key) };
  const restored = readSignInPendingSync(reader, now);
  expect(restored).toEqual({ startedAt: new Date(now()), returnHref: href });
  expect(signInReturnHrefFromPending(restored)).toBe(href);
  expect(
    readSignInPendingSync(reader, () => now() + SIGN_IN_PENDING_TTL_MS + 1)
  ).toBeNull();
  await new SignInPendingStore(reopened).clear();
  expect(await storage.getItem(SIGN_IN_PENDING_KEY)).toBeNull();
  expect(readSignInPendingSync(reader, now)).toBeNull();
});

test('a rejected return route replaces the old destination with the home fallback', async () => {
  const storage = createInMemorySecureStorage();
  const pending = new SignInPendingStore(createSecureStorageStore(storage));
  const now = () => 2000;
  await pending.mark(now, { returnHref: '/profile' });
  const callback = '/sso-callback?from=games';
  expect(resolveSignInReturnHref(callback)).toBeUndefined();
  await pending.mark(now, { returnHref: callback });
  const raw = await storage.getItem(SIGN_IN_PENDING_KEY);
  expect(raw).toBe(
    JSON.stringify({ startedAt: new Date(now()).toISOString() })
  );
  const restored = readSignInPendingSync({ getItem: () => raw }, now);
  expect(restored).toEqual({ startedAt: new Date(now()) });
  expect(signInReturnHrefFromPending(restored)).toBe('/');
});

test('an unavailable or malformed navigation store leaves no return destination', () => {
  const now = () => 1000;
  const blocked = {
    getItem(): never {
      throw new Error('Storage unavailable');
    },
  };
  for (const reader of [undefined, blocked, { getItem: () => '{' }]) {
    const restored = readSignInPendingSync(reader, now);
    expect(restored).toBeNull();
    expect(signInReturnHrefFromPending(restored)).toBe('/');
  }
});
