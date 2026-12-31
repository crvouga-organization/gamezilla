import { expect, test } from 'bun:test';
import { appScreenPaths } from '@product/app-shell-harness/app-screen-paths';

test('every screen of the app is an address a device can open', () => {
  const paths = appScreenPaths();
  expect(paths).toContain('/');
  expect(paths).toContain('/profile');
  expect(paths).toContain('/more');
  expect(paths.length).toBeGreaterThan(20);
  for (const path of paths) {
    expect(path.startsWith('/')).toBe(true);
    expect(path).not.toContain(':');
  }
});

test('a route that takes a value opens with a sample one, once', () => {
  const paths = appScreenPaths();
  expect(paths).toContain('/space/sample');
  expect(new Set(paths).size).toBe(paths.length);
});

test('the sign-in return is not a screen', () => {
  expect(appScreenPaths()).not.toContain('/sso-callback');
});

test('the address that opens a board is not a screen of its own', () => {
  expect(appScreenPaths()).not.toContain('/play');
  expect(appScreenPaths()).toContain('/play/sample');
});
