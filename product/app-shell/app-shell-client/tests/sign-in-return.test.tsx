import { expect, test } from 'bun:test';
import { createClient } from '@product/app-root-client/create-client';
import { APP_SUB_CLIENTS } from '@product/app-shell-client/app-sub-clients';
import { APP } from '@product/app-shell-shared/app-subs';
import { Handles } from '@product/test-ids-shared/handles';
import { memoryHistory } from '@solidjs/router';
import { fireEvent, render, screen } from '@solidjs/testing-library';
import { type HarnessClientEnv, harnessClientEnv } from './harness-client-env';

type Server = HarnessClientEnv['env']['server'];

function signInServer(
  { env }: HarnessClientEnv,
  accountId: string,
  recheck?: Promise<Response>
) {
  let nextCheck: Promise<Response> | undefined;
  const checking = Promise.withResolvers<undefined>();
  const server: Server = async (input, init) => {
    const path = new URL(
      input instanceof Request ? input.url : input,
      env.serverUrl
    ).pathname;
    if (path === '/api/auth/session') {
      if (init?.method === 'POST')
        return Response.json({ token: 'new-session' });
      if (nextCheck !== undefined) {
        checking.resolve(undefined);
        return nextCheck;
      }
      return Response.json({ user: { id: 'alice' } });
    }
    if (path === '/api/identity/refresh') return Response.json({ accountId });
    if (
      recheck !== undefined &&
      path === '/api/query' &&
      nextCheck === undefined &&
      new Headers(init?.headers).has('authorization')
    ) {
      nextCheck = recheck;
      return Response.json({}, { status: 401 });
    }
    return env.server(input, init);
  };
  return { server, checking: checking.promise };
}

async function returnToAccount(options: {
  recheck?: Promise<Response>;
  saving?: { key: string; gate: Promise<void> };
}) {
  const harness = await harnessClientEnv({ seed: 29 });
  const { env, session } = harness;
  const account = env.createId();
  const guest = env.createId();
  await env.secureStorage.write('lastLocalAccountId', guest);
  await env.secureStorage.write('deviceId', env.createId());
  await env.secureStorage.write(
    'signInPending',
    JSON.stringify({
      startedAt: new Date(env.clock.now()).toISOString(),
      returnHref: '/more/account',
    })
  );
  const saved = env.secureStorage.storage;
  const { saving } = options;
  if (saving) {
    const setItem = saved.setItem.bind(saved);
    saved.setItem = async (key, value) => {
      if (key === saving.key && value !== guest) await saving.gate;
      await setItem(key, value);
    };
  }
  const { server, checking } = signInServer(harness, account, options.recheck);
  const client = createClient(
    { ...env, server },
    {
      subs: APP_SUB_CLIENTS,
      loadApp: () => Promise.resolve(APP),
    }
  );
  const history = memoryHistory();
  history.set({ value: '/sso-callback?code=issued' });
  const view = render(() => <client.App embedded history={history} />);
  return {
    account,
    guest,
    saved,
    history,
    checking,
    async settle() {
      await session.advanceTime(1_000);
      await session.waitForIdle();
    },
    async [Symbol.asyncDispose]() {
      view.unmount();
      await client.close();
      await harness.dispose();
    },
  };
}

test('a busy session check after the Signed in message keeps Account signed in on this device', async () => {
  const recheck = Promise.withResolvers<Response>();
  await using app = await returnToAccount({ recheck: recheck.promise });
  await app.settle();
  await app.checking;
  expect(await screen.findByTestId(Handles.authSignedInDone)).toHaveTextContent(
    'Signed in'
  );
  expect(app.history.get()).toBe('/more/account');
  recheck.resolve(Response.json({}, { status: 503 }));
  await app.settle();
  expect(screen.queryByTestId(Handles.accountSignIn)).toBeNull();
  expect(screen.getByTestId(Handles.accountSignOut)).toBeVisible();
  expect(await app.saved.getItem('sessionToken')).toBe('new-session');
  expect(await app.saved.getItem('lastLocalAccountId')).toBe(app.account);
}, 30_000);

test.each(['sessionToken', 'lastLocalAccountId'])(
  'a failed save of %s offers another try without reporting success',
  async (key) => {
    const saving = Promise.withResolvers<undefined>();
    await using app = await returnToAccount({
      saving: { key, gate: saving.promise },
    });
    await app.settle();
    expect(await screen.findByText('Signing in…')).toBeVisible();
    expect(screen.queryByTestId(Handles.authSignedInDone)).toBeNull();
    saving.reject(new Error('device storage full'));
    await app.settle();
    expect(
      await screen.findByTestId(Handles.authSignInFailed)
    ).toHaveTextContent('Try again');
    expect(screen.queryByTestId(Handles.authSignedInDone)).toBeNull();
    expect(await app.saved.getItem('sessionToken')).toBeNull();
    expect(await app.saved.getItem('lastLocalAccountId')).toBe(app.guest);
    expect(await app.saved.getItem('signInPending')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await app.settle();
    expect(screen.queryByTestId(Handles.authSignInFailed)).toBeNull();
    expect(screen.getByRole('dialog')).toBeVisible();
  },
  30_000
);
