// @io-wall-ok timers
import { expect, test } from 'bun:test';
import { i18n } from '@lingui/core';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { AppPreferences } from '@platform/design-system-client/application-host';
import { I18nProvider } from '@platform/lingui-solid-client/runtime';
import { createInMemorySecureStorage } from '@platform/secure-storage-shared/impl-memory';
import { createSecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import { ClientEnvProvider } from '@product/app-env-client/client-env-context';
import type { AppSyncEnginePool } from '@product/app-env-client/sync-engine-pool';
import { composeSubClients } from '@product/app-module-client/compose-client';
import { composeSubs } from '@product/app-module-shared/compose';
import { AppProvidersOuter } from '@product/app-root-client/app-providers';
import { AppCompositionProvider } from '@product/app-root-client/app-subs-context';
import { BROWSER_APP_HOST } from '@product/app-root-client/embedded-app-context';
import { LocalIdentityProvider } from '@product/app-root-client/identity-context';
import { clearLocalDatabaseReady } from '@product/app-root-client/local-db-boot-marker';
import { SyncEngineBoot } from '@product/app-root-client/sync-engine-boot';
import { SyncStatusRoot } from '@product/app-root-client/sync-status-context';
import {
  DEVICE_ID_KEY,
  LAST_LOCAL_ACCOUNT_ID_KEY,
} from '@product/auth-shared/auth-storage-keys';
import { render } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { clientEnvDouble } from './client-env-double';

const PROMPT_TAP_MS = 1_000;
const TURN_MS = 50;

async function firstVisit() {
  clearLocalDatabaseReady();
  const time = createHarnessClock();
  const storage = createInMemorySecureStorage();
  await storage.setItem(LAST_LOCAL_ACCOUNT_ID_KEY, 'alice');
  await storage.setItem(DEVICE_ID_KEY, 'device-1');
  const env = clientEnvDouble({
    clock: time.clock,
    timers: time.timers,
    server: async () => Response.json({}),
    secureStorage: createSecureStorageStore(storage),
  });
  let opens = 0;
  const pool: AppSyncEnginePool = {
    getOrCreate: () => {
      opens += 1;
      return new Promise(() => undefined);
    },
    mutationRegistry: () => Promise.resolve({}),
    peekReady: () => null,
    releaseAll: () => Promise.resolve(),
  };
  const view = render(() => (
    <I18nProvider i18n={i18n}>
      <ClockProvider clock={env.clock} timers={env.timers}>
        <AppPreferences kv={env.kv} motion={env.motion}>
          <ClientEnvProvider env={env} syncEnginePool={pool}>
            <AppCompositionProvider
              value={{
                clients: composeSubClients([]),
                loadApp: () => Promise.resolve(composeSubs([])),
              }}
            >
              <AppProvidersOuter host={BROWSER_APP_HOST}>
                <SyncStatusRoot>
                  <LocalIdentityProvider>
                    <SyncEngineBoot>{null}</SyncEngineBoot>
                  </LocalIdentityProvider>
                </SyncStatusRoot>
              </AppProvidersOuter>
            </AppCompositionProvider>
          </ClientEnvProvider>
        </AppPreferences>
      </ClockProvider>
    </I18nProvider>
  ));
  const pass = async (ms: number): Promise<void> => {
    const turns = ms / TURN_MS;
    for (let turn = 0; turn < turns; turn += 1) {
      await Bun.sleep(0);
      flush();
      time.clock.advance(TURN_MS);
      flush();
    }
    await Bun.sleep(0);
    flush();
  };
  return { pass, opens: () => opens, unmount: view.unmount };
}

// regression: first-tap-waits-for-the-database-to-open
test('a first visit opens its database once, within a second and without a tap', async () => {
  const visit = await firstVisit();
  try {
    await visit.pass(TURN_MS);
    expect(visit.opens()).toBe(0);
    await visit.pass(PROMPT_TAP_MS);
    expect(visit.opens()).toBe(1);
  } finally {
    visit.unmount();
  }
});
