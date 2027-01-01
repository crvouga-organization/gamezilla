import { expect, test } from 'bun:test';
import { createClient } from '@product/app-root-client/create-client';
import { APP_SUB_CLIENTS } from '@product/app-shell-client/app-sub-clients';
import { APP } from '@product/app-shell-shared/app-subs';
import { Handles } from '@product/test-ids-shared/handles';
import { memoryHistory } from '@solidjs/router';
import { render, screen } from '@solidjs/testing-library';
import { type HarnessClientEnv, harnessClientEnv } from './harness-client-env';

function busyServer({ env }: HarnessClientEnv, accountId: string) {
  const recheck = Promise.withResolvers<Response>();
  const checking = Promise.withResolvers<void>();
  let refusedQuery = false;
  const server: typeof env.server = async (input, init) => {
    const path = new URL(String(input), env.serverUrl).pathname;
    if (path === '/api/auth/session') {
      if (init?.method === 'POST') return Response.json({ token: 'new-session' });
      if (refusedQuery) {
        checking.resolve();
        return recheck.promise;
      }
      return Response.json({ user: { id: 'alice' } });
    }
    if (path === '/api/identity/refresh') return Response.json({ accountId });
    if (path === '/api/query' && !refusedQuery && new Headers(init?.headers).has('authorization')) {
      refusedQuery = true;
      return Response.json({}, { status: 401 });
    }
    return env.server(input, init);
  };
  return {server, checking: checking.promise, recheck};
}

// regression: signed-in-then-back-to-guest
test('a busy session check after the Signed in message keeps Account signed in on this device', async () => {
  const harness = await harnessClientEnv({ seed: 29 });
  const { env, session } = harness;
  const account = env.createId();
  await env.secureStorage.write('lastLocalAccountId', env.createId());
  await env.secureStorage.write('deviceId', env.createId());
  await env.secureStorage.write('signInPending', JSON.stringify({
    startedAt: new Date(env.clock.now()).toISOString(), returnHref: '/more/account',
  }));
  const { server, checking, recheck } = busyServer(harness, account);
  const client = createClient({ ...env, server }, {
    subs: APP_SUB_CLIENTS, loadApp: () => Promise.resolve(APP),
  });
  const history = memoryHistory();
  history.set({ value: '/sso-callback?code=issued' });
  const view = render(() => <client.App embedded history={history} />);
  try {
    await session.advanceTime(1_000);
    await session.waitForIdle();
    await checking;
    expect(await screen.findByTestId(Handles.authSignedInDone)).toHaveTextContent('Signed in');
    expect(history.get()).toBe('/more/account');
    recheck.resolve(Response.json({}, { status: 503 }));
    await session.advanceTime(1_000);
    await session.waitForIdle();
    expect(screen.queryByTestId(Handles.accountSignIn)).toBeNull();
    expect(screen.getByTestId(Handles.accountSignOut)).toBeVisible();
    const saved = env.secureStorage.storage;
    expect(await saved.getItem('sessionToken')).toBe('new-session');
    expect(await saved.getItem('lastLocalAccountId')).toBe(account);
  } finally {
    view.unmount();
    await client.close();
    await harness.dispose();
  }
}, 30_000);
