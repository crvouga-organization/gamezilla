import { cliHttp } from '@libs/secrets-shared-ts/cli-io';
import type { SecretInput } from '@libs/secrets-shared-ts/secret';
import { requireNonEmpty, Secret } from '@libs/secrets-shared-ts/secret';
import { SUBSCRIPTION_PROVIDER_MODULES } from '@pkgs/billing-providers-server-ts/billing-providers';
import type { SubscriptionProviderSecretDef } from '@pkgs/billing-root-shared-ts/provider-module';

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
