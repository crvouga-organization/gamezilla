import { describe, expect, test } from 'bun:test';
import { normalizePath } from '@pkgs/ui-root-shared-ts/href';

// regression: trailing-slash-address-blank
describe('a trailing slash names the same screen', () => {
  test.each([
    ['/profile/', '/profile'],
    ['/profile//', '/profile'],
    ['/profile/friends/', '/profile/friends'],
    ['profile/', '/profile'],
    ['//', '/'],
  ])('%s is %s', (address, screen) => {
    expect(normalizePath(address)).toBe(screen);
  });

  test.each([
    ['/search/?q=a/', '/search?q=a/'],
    ['/search?next=/profile/', '/search?next=/profile/'],
    ['/more/#top/', '/more#top/'],
    ['/?tab=discover', '/?tab=discover'],
    ['?tab=discover', '/?tab=discover'],
  ])('%s keeps what follows the path', (address, expected) => {
    expect(normalizePath(address)).toBe(expected);
  });

  test.each(['/', '/profile', '/space/abc'])('%s is unchanged', (address) => {
    expect(normalizePath(address)).toBe(address);
  });
});
