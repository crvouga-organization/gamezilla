import { SUBSCRIPTION_PROVIDER_MODULES } from '@platform/payments-providers-server/billing-providers';
import { cliHttp } from '@product/infra-secrets-shared/cli-io';
import { requireNonEmpty, Secret } from '@product/infra-secrets-shared/secret';

export const BILLING_VENDOR_SECRETS: readonly Secret[] =
  SUBSCRIPTION_PROVIDER_MODULES.flatMap((provider) => provider.secrets).map(
    (def) =>
      new Secret({
        ...def,
        validate: async ({ secretValue }) => {
          requireNonEmpty(secretValue, def.name);
          await def.validate({ secretValue, fetch: cliHttp.fetch });
        },
      })
  );
