import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { createSecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import { createInhouseAuthClient } from '@platform/sign-in-inhouse-client/create-inhouse-auth-client';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { ClientEnvProvider } from '@product/app-env-client/client-env-context';
import { createAppSyncEnginePool } from '@product/app-env-client/sync-engine-pool';
import { AppAuthProvider } from '@product/app-root-client/app-auth-provider';
import { AppInfrastructureProvider } from '@product/app-root-client/app-infrastructure-provider';
import { createAppBearerTokenStore, createSecureStoreAuthClientStorage } from '@product/app-root-shared/auth-client-storage';
import { AccountScreen } from '@product/auth-client/account-screen';
import { AuthModalsProvider } from '@product/auth-client/auth-modals-provider';
import { DEVICE_ID_KEY, LAST_LOCAL_ACCOUNT_ID_KEY, SESSION_TOKEN_KEY } from '@product/auth-shared/auth-storage-keys';
import { SignInPendingStore } from '@product/auth-shared/sign-in-pending-parse';
import { Handles } from '@product/test-ids-shared/handles';
import { createRouter, memoryHistory } from '@solidjs/router';
import { cleanup, screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { clientEnvDouble } from './client-env-double';
import { syncEngineDouble } from './sync-engine-double';

afterEach(cleanup);

const ACCOUNT = '11111111-1111-4111-8111-111111111111';
const GUEST = '22222222-2222-4222-8222-222222222222';
const CALLBACK = 'https://app.test/sso-callback';

async function settle() {
  for(let i=0;i<100;i++) await Promise.resolve();
  flush();
}

async function returnToAccount(failure?: Promise<void>) {
  let status = 200;
  const base = clientEnvDouble();
  const store = createSecureStorageStore({
    ...base.secureStorage.storage,
    async setItem(key, value) {
      if (key === SESSION_TOKEN_KEY && failure !== undefined) await failure;
      await base.secureStorage.storage.setItem(key, value);
    }
  });
  await store.write(DEVICE_ID_KEY, '33333333-3333-4333-8333-333333333333');
  await store.write(LAST_LOCAL_ACCOUNT_ID_KEY, GUEST);
  await new SignInPendingStore(store).mark(base.clock.now, {returnHref:'/more/account'});
  const env = clientEnvDouble({
    secureStorage: store,
    createId: () => GUEST,
    server: async (input, init) => {
      const path = new URL(String(input)).pathname;
      if(path === '/api/auth/session') {
        if(init?.method === 'POST') return Response.json({token:'new-session'});
        return Response.json({user:{id:'external-user'}}, {status});
      }
      if(path === '/api/identity/refresh') return Response.json({accountId: ACCOUNT});
      if(path === '/api/identity/anon/ensure') return Response.json({userId: GUEST, isAnon:true});
      return Response.json({});
    },
    createAuthClient: () => port,
  });
  const port = createInhouseAuthClient({
    baseURL: env.serverUrl, callbackUrl: CALLBACK,
    clock:env.clock, timers:env.timers, fetch:env.server,
    bearerStore: createAppBearerTokenStore(createSecureStoreAuthClientStorage(store)),
  });
  const pool = createAppSyncEnginePool({loadMutations:async()=>({})});
  const engine = syncEngineDouble({ watch: () => ({getSnapshot:()=>[], getHydrated:()=>true, subscribe:()=>()=>undefined}) });
  const Router = createRouter({ routes: [], history: memoryHistory() });
  renderWithI18n(() => (
    <Router>{() => (
      <ClientEnvProvider env={env} syncEnginePool={pool}>
        <AppInfrastructureProvider>
          <AppAuthProvider>
            <TaskContext scope="application" viewport={{width:1200,height:900}} destination={{push:()=>undefined,replace:()=>undefined,back:()=>undefined,canGoBack:()=>false}}>
              <SyncEngineProvider value={engine}>
                <AuthModalsProvider>
                  <AccountScreen canDeleteAccount={false} canExportData={false}/>
                </AuthModalsProvider>
              </SyncEngineProvider>
            </TaskContext>
          </AppAuthProvider>
        </AppInfrastructureProvider>
      </ClientEnvProvider>
    )}</Router>
  ));
  await settle();
  expect(screen.queryByTestId(Handles.accountSignIn)).not.toBeNull();
  await port.completeHostedAuthRedirect?.(CALLBACK+'?code=issued');
  await settle();

  return {store, check:async (next:number) => {
    status = next;
    await port.session.refresh();
    await settle();
  }};
}

test('a temporary session check failure after Signed in keeps the account until the server refuses the session', async () => {
  const app = await returnToAccount();
  await app.check(503);
  expect(app.store.getValue(SESSION_TOKEN_KEY)).toBe('new-session');
  expect(app.store.getValue(LAST_LOCAL_ACCOUNT_ID_KEY)).toBe(ACCOUNT);
  expect(screen.queryByTestId(Handles.accountSignIn)).toBeNull();
  expect(screen.queryByTestId(Handles.accountSignOut)).not.toBeNull();
  await app.check(401);
  expect(app.store.getValue(SESSION_TOKEN_KEY)).toBeNull();
  expect(screen.queryByTestId(Handles.accountSignIn)).not.toBeNull();
});

test('when the browser refuses to save a new session it never says Signed in',async () => {
  const gate = Promise.withResolvers<void>();
  const app = await returnToAccount(gate.promise);
  const premature = screen.queryByTestId(Handles.authSignedInDone) !== null;
  gate.reject(new Error('out of storage'));
  await settle();
  expect(app.store.getValue(SESSION_TOKEN_KEY)).toBeNull();
  expect(premature).toBe(false);
  expect(screen.queryByTestId(Handles.authSignInFailed)).not.toBeNull();
});
