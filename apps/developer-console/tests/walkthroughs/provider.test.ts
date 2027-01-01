import { expect, test } from 'bun:test';
import { Handles as H } from '@product/test-ids-shared/handles';
import type { Player } from '@product/walkthrough-harness/director';
import {
  grantAccess,
  loadAppOnDevices,
} from '../../scripts/walkthroughs/actions/account-actions';

const app = 'http://127.0.0.1:18444';

for (const [all, expected] of [
  ['A', ['A']],
  ['AB', ['AB']],
  ['ABC', ['AB', 'C']],
  ['ABCD', ['AB', 'CD']],
] as const) {
  test(`app loads for ${all} keep the shared devices together and bound simultaneous starts`, async () => {
    const loads: string[] = [];
    const load = async () => {};
    let active = 0;
    await loadAppOnDevices(
      {
        all,
        async together(ids, action) {
          expect(action).toBe(load);
          expect(active).toBe(0);
          active += ids.length;
          loads.push(ids);
          await Promise.resolve();
          active -= ids.length;
        },
      },
      load
    );
    expect(loads).toEqual([...expected]);
  });
}

function consent(result: 'success' | 'failed' | 'stuck') {
  const events: string[] = [];
  let returned = false;
  const waitForURL: Player['page']['waitForURL'] = async (accept) => {
    if (typeof accept !== 'function') throw Error('Expected origin check');
    expect(events).toEqual(['oauth-mock-allow']);
    expect(
      accept(new URL('http://127.0.0.1:18440/api/auth/callback/google'))
    ).toBe(false);
    expect(accept(new URL('/sso-callback?code=test', app))).toBe(false);
    if (result === 'stuck') throw Error('Still on callback');
    expect(accept(new URL('/more/account', app))).toBe(true);
    returned = true;
    events.push('returned');
  };
  const hit: Player['hit'] = async (...ids) => {
    events.push(...ids);
  };
  const see: Player['see'] = async (id) => {
    if (!returned) throw Error('Provider navigation used the toast timeout');
    if (result !== 'success') throw Error('No success toast');
    events.push('visible ' + id);
  };
  return { player: { page: { waitForURL }, hit, see }, events };
}

test('provider navigation finishes before the visible signed-in checkpoint', async () => {
  const { player, events } = consent('success');
  await grantAccess(player, app);
  expect(events).toEqual([
    'oauth-mock-allow',
    'returned',
    'visible ' + H.authSignedInDone,
    H.authSignedInDone,
  ]);
});

test('returning to the app without sign-in success still fails', async () => {
  const { player, events } = consent('failed');
  await expect(grantAccess(player, app)).rejects.toThrow('No success toast');
  expect(events).not.toContain(H.authSignedInDone);
});

test('the callback page itself cannot satisfy a sign-in', async () => {
  const { player, events } = consent('stuck');
  await expect(grantAccess(player, app)).rejects.toThrow('Still on callback');
  expect(events).toEqual(['oauth-mock-allow']);
});
