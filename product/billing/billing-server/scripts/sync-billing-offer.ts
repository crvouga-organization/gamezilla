// @io-wall-ok process environment

import { wallClock } from '@platform/clock-shared/wall';
import { createGlobalHttpClient } from '@platform/http-client-shared/global';
import { createLogger } from '@platform/logger-shared/logger';
import {
  SUBSCRIPTION_PROVIDER_MODULES,
  subscriptionSecretReader,
} from '@platform/payments-providers-server/billing-providers';
import { syncBillingOffer } from '@product/billing-shared/sync-billing-offer';
import { isProductionEnv } from '@product/infra-shared/env-file';
import { LOCAL_SECRETS_ENV, secretsEnv } from '@product/infra-shared/envs';
import { createBillingScriptSecretStore } from './billing-script-secret-store';

const log = createLogger({ name: 'billing sync', now: wallClock.now });
const cliHttp = createGlobalHttpClient();

await syncBillingOffer({
  production: isProductionEnv(
    secretsEnv(process.env['SECRETS_ENV']?.trim() || LOCAL_SECRETS_ENV)
  ),
  createSecretReader: async () =>
    subscriptionSecretReader(
      await createBillingScriptSecretStore({
        fetchFn: cliHttp.fetch.bind(cliHttp),
        now: wallClock.now,
      })
    ),
  modules: SUBSCRIPTION_PROVIDER_MODULES,
  now: wallClock.now,
  fetch: cliHttp.fetch.bind(cliHttp),
  log,
}).catch((e: unknown) => {
  console.error(
    '[billing sync] failed',
    e instanceof Error ? e.message : String(e)
  );
  process.exit(1);
});
