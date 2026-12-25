import { expect, test } from 'bun:test';
import { isTabRoutePath } from '@libs/app-root-client-ts/product-app';

const ROUTES = [
  { path: '/', tab: true },
  { path: '/search', tab: true },
  { path: '/notifications', tab: true },
  { path: '/profile', tab: true },
  { path: '/space/:id' },
  { path: '/profile/social-privacy' },
  { path: '/more/account' },
] as const;

test('isTabRoutePath allows eager tab warming only on tab routes, not space or settings deep links', () => {
  expect(isTabRoutePath(ROUTES, '/')).toBe(true);
  expect(isTabRoutePath(ROUTES, '/profile')).toBe(true);
  expect(isTabRoutePath(ROUTES, '/search/')).toBe(true);
  expect(
    isTabRoutePath(ROUTES, '/space/eefb37c3-e1ad-4bb1-bdb2-8d7220c50964')
  ).toBe(false);
  expect(isTabRoutePath(ROUTES, '/profile/social-privacy')).toBe(false);
  expect(isTabRoutePath(ROUTES, '/more/account')).toBe(false);
});
