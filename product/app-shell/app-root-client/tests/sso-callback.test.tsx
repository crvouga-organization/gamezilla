import { expect, test } from 'bun:test';
import { i18n } from '@lingui/core';
import { I18nProvider } from '@platform/lingui-solid-client/runtime';
import type { AppRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { hrefToPath, TaskSession } from '@platform/ui-semantic-client/testing';
import { ClientEnvProvider } from '@product/app-env-client/client-env-context';
import { createAppSyncEnginePool } from '@product/app-env-client/sync-engine-pool';
import SsoCallbackRoute from '@product/app-root-client/sso-callback';
import { AuthClientProvider } from '@product/auth-client/auth-client-provider';
import { SIGN_IN_PENDING_KEY } from '@product/auth-shared/auth-storage-keys';
import { cleanup } from '@solidjs/testing-library';
import { authClientPortDouble } from './auth-client-port-double';
import { clientEnvDouble } from './client-env-double';
import { renderChrome } from './render-chrome';

test.each(['success', 'failure'] as const)(
  'the callback waits for %s before restoring the original screen',
  async (outcome) => {
    const env = clientEnvDouble();
    await env.secureStorage.write(
      SIGN_IN_PENDING_KEY,
      JSON.stringify({
        startedAt: '1970-01-01T00:00:00.000Z',
        returnHref: '/space/original?tab=players',
      })
    );
    const pool = createAppSyncEnginePool({
      loadMutations: () => Promise.resolve({}),
    });
    const completion = Promise.withResolvers<undefined>();
    const calls: string[] = [];
    const port = authClientPortDouble({
      completeHostedAuthRedirect: () => {
        calls.push('exchange');
        return completion.promise;
      },
    });
    const router: AppRouter = {
      push: () => {
        throw new Error('The callback must replace its history entry');
      },
      replace: (href) => calls.push(hrefToPath(href)),
      back: () => {
        throw new Error('The callback must restore the stored screen');
      },
      canGoBack: () => false,
    };
    renderChrome(() => (
      <ClientEnvProvider env={env} syncEnginePool={pool}>
        <I18nProvider i18n={i18n}>
          <AuthClientProvider port={port}>
            <TaskSession scope="content" destination={router}>
              <SsoCallbackRoute />
            </TaskSession>
          </AuthClientProvider>
        </I18nProvider>
      </ClientEnvProvider>
    ));
    expect(calls).toEqual(['exchange']);
    await env.secureStorage.write(SIGN_IN_PENDING_KEY, null);
    if (outcome === 'success') completion.resolve(undefined);
    else completion.reject(new Error('provider_failed'));
    await completion.promise.catch(() => undefined);
    await Promise.resolve();
    expect(calls).toEqual(['exchange', '/space/original?tab=players']);
  }
);

// regression: claim-username-cancel-returns-to-edit
test('a callback mounted again by the sign-in still returns to the original screen', async () => {
  const env = clientEnvDouble();
  await env.secureStorage.write(
    SIGN_IN_PENDING_KEY,
    JSON.stringify({
      startedAt: '1970-01-01T00:00:00.000Z',
      returnHref: '/space/original?tab=players',
    })
  );
  const pool = createAppSyncEnginePool({
    loadMutations: () => Promise.resolve({}),
  });
  const port = authClientPortDouble({
    completeHostedAuthRedirect: () => Promise.resolve(),
  });
  const returned: string[] = [];
  const router: AppRouter = {
    push: () => undefined,
    replace: (href) => returned.push(hrefToPath(href)),
    back: () => undefined,
    canGoBack: () => false,
    currentHref: () => '/sso-callback?code=one-time-code',
  };
  const mount = () =>
    renderChrome(() => (
      <ClientEnvProvider env={env} syncEnginePool={pool}>
        <I18nProvider i18n={i18n}>
          <AuthClientProvider port={port}>
            <TaskSession scope="content" destination={router}>
              <SsoCallbackRoute />
            </TaskSession>
          </AuthClientProvider>
        </I18nProvider>
      </ClientEnvProvider>
    ));
  mount();
  cleanup();
  await env.secureStorage.write(SIGN_IN_PENDING_KEY, null);
  mount();
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  expect(returned.at(-1)).toBe('/space/original?tab=players');
  expect(returned).not.toContain('/');
});
