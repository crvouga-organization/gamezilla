import { expect, test } from 'bun:test';
import { localLink } from '../src/mobile-links';

const origin = 'https://www.example.com';
test('verified product links keep callback parameters, puzzle routes, daily puzzle routes, and profile routes', () => {
  for (const path of [
    '/sso-callback?code=123',
    '/chess/puzzle/abc#board',
    '/profile/user/alice?tab=games',
    '/chess/multiplayer',
    '/connect-four/multiplayer',
    '/daily/sokoban',
    '/daily/sokoban/22',
  ]) {
    expect(localLink(origin + path, origin)).toBe(path);
  }
});
test('foreign origins, credentials and unsupported paths cannot navigate the bridge', () => {
  for (const url of [
    'javascript:void(0)',
    'invalid',
    'https://www.example.com.evil.test/sso-callback',
    'https://other@www.example.com/sso-callback',
    origin + '//evil.test',
    origin + '/daily/sokoban/22/more',
    origin + '/assets/app.js',
    origin + '/chess/multiplayer/more',
    origin + '/bad%2Fgame/multiplayer',
    'https://other.test/chess/multiplayer',
  ]) {
    expect(localLink(url, origin)).toBeNull();
  }
});
