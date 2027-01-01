import { expect, mock, test } from 'bun:test';
import {
  createAuthNavigationHandlers,
  createShareLink,
} from '@platform/device-capacitor-client/wall-capacitor-navigation';
import { GAME_OUTLINES } from '@product/app-shell-client/game-outlines';
import { webOrigin } from '@product/product-identity-shared/brand-hosts';
import { localLink, mobileLinkPolicy } from '../src/mobile-links';

const origin = webOrigin();
const host = new URL(origin).host;
const space = '/space/6f1d2c9e-0b54-4c0e-9a53-2f7f5a0d1b77';
const policy = mobileLinkPolicy();

test.each([
  space,
  '/play',
  ...GAME_OUTLINES.map((game) => `/play/${game.id}`),
  '/chess/puzzle/01Xbe',
  '/profile/user/alice',
  '/daily/sokoban/22',
  '/result/4-0101010',
  '/result/rnb1kbnr-pppp1ppp-8-4p3-6Pq-5P2-PPPPP2P-RNBQKBNR_w_KQkq_-_1_3',
  '/result/5rk1-8-8-8-8-8-5PPP-3r2K1_w_-_-_0_30_960-518',
])('native sharing and opening agree on %s', async (path) => {
  const send = mock(async () => ({}));
  const opened: string[] = [];
  const share = createShareLink(policy, { share: send });
  const { onLink } = createAuthNavigationHandlers(
    policy,
    { pending: undefined },
    {
      presentRoute: (route) => opened.push(route),
    }
  );
  const details = { title: 'Game night', text: 'Play a game' };
  await share(path, details);
  expect(send).toHaveBeenCalledExactlyOnceWith({
    url: origin + path,
    ...details,
  });
  onLink({ url: origin + path });
  expect(opened).toEqual([path]);
});

test('malformed and foreign links never reach the native share sheet', async () => {
  const send = mock(async () => ({}));
  const share = createShareLink(policy, { share: send });
  for (const path of [
    'https://foreign.test' + space,
    '//foreign.test/result/4-0101010',
    `https://other@${host}${space}`,
    `http://${host}${space}`,
    `https://${host}:8443/result/4-0101010`,
    '/space/',
    '/space/not-a-uuid',
    '/space/multiplayer',
    space + '/extra',
    space + '%2Fextra',
    '/result/',
    '/result/multiplayer',
    '/result/private',
    '/result/4-01234567',
    '/result/4-0101010/extra',
    '/result/4-0101010%2Fextra',
  ]) {
    await expect(share(path)).rejects.toThrow('Invalid shared route');
  }
  expect(send).not.toHaveBeenCalled();
});

test('verified Android links include shared spaces and final boards', async () => {
  const manifest = await Bun.file(
    new URL('../android/app/src/main/AndroidManifest.xml', import.meta.url)
  ).text();
  const verified = manifest.match(
    /<intent-filter android:autoVerify="true">[\s\S]*?<\/intent-filter>/
  )?.[0];
  expect(verified).toContain(
    'android:scheme="https" android:host="${webHost}"'
  );
  expect(verified).toContain('android:pathPrefix="/space/"');
  expect(verified).toContain('android:pathPrefix="/result/"');
  expect(verified).toContain('android:path="/play"');
  expect(verified).toContain('android:pathPrefix="/play/"');
});

test('verified product links keep callback parameters, puzzle routes, daily puzzle routes, and profile routes', () => {
  for (const path of [
    '/sso-callback?code=123',
    '/chess/puzzle/abc#board',
    '/profile/user/alice?tab=games',
    '/chess/multiplayer',
    '/connect-four/multiplayer',
    '/play/numberlink?gameId=chess#board',
    '/daily/sokoban',
    '/daily/sokoban/22',
    space + '?game=chess#board',
  ]) {
    expect(localLink(origin + path, origin)).toBe(path);
  }
});
test('foreign origins, credentials and unsupported paths cannot navigate the bridge', () => {
  for (const url of [
    'javascript:void(0)',
    'invalid',
    origin + '.evil.test/sso-callback',
    `https://other@${host}/sso-callback`,
    origin + '//evil.test',
    origin + '/daily/sokoban/22/more',
    origin + '/assets/app.js',
    origin + '/chess/multiplayer/more',
    origin + '/bad%2Fgame/multiplayer',
    origin + '/playful',
    origin + '/play/',
    origin + '/play/unavailable',
    origin + '/play/multiplayer',
    origin + '/play/chess/extra',
    origin + '/play/chess%2Fextra',
    'https://other.test/play/chess',
    'https://other.test/chess/multiplayer',
  ]) {
    expect(localLink(url, origin)).toBeNull();
  }
});
