import { cliHttp } from '@product/infra-secrets-shared/cli-io';
import type { SecretInput } from '@product/infra-secrets-shared/secret';
import { requireNonEmpty, Secret } from '@product/infra-secrets-shared/secret';
import { SUBSCRIPTION_PROVIDER_MODULES } from '@platform/payments-providers-server/billing-providers';
import type { SubscriptionProviderSecretDef } from '@platform/payments-shared/provider-module';

function wrap(def: SubscriptionProviderSecretDef): Secret {
  return new Secret({
    name: def.name,
    hint: def.hint,
    optional: def.optional,
    pushToApiWorker: def.pushToApiWorker,
    validate: async (input: SecretInput) => {
      requireNonEmpty(input.secretValue, def.name);
      await def.validate({
        secretValue: input.secretValue,
        fetch: cliHttp.fetch.bind(cliHttp),
      });
    },
  });
}

export const BILLING_VENDOR_SECRETS: readonly Secret[] =
  SUBSCRIPTION_PROVIDER_MODULES.flatMap((module) => module.secrets).map(wrap);
