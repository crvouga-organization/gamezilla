// @io-wall-ok environment

import { assertNonProdDatabaseUrlForTooling } from '@platform/database-url-policy-server/database-url-policy-tooling';
import type { ObjectStore } from '@platform/object-store-shared/interface';
import { createScriptSecretStore } from '@platform/secret-store-shared/create-script-secret-store';
import { resolveSecretsScope } from '@platform/secrets-config-server/secrets-scope';
import { isProductionEnv } from '@product/infra-shared/env-file';
import { type SecretsEnv, secretsEnv } from '@product/infra-shared/envs';

export type ToolingDatabaseUrlArgs = {
  readonly configStore: ObjectStore;
  readonly surface: string;
  readonly guardEnv?: (env: SecretsEnv) => void;
};

export async function resolveToolingDatabaseUrl(
  args: ToolingDatabaseUrlArgs
): Promise<{ readonly databaseUrl: string; readonly env: SecretsEnv }> {
  const env = secretsEnv(
    process.env['SECRETS_ENV']?.trim() ||
      (await resolveSecretsScope(args.configStore)).env
  );
  args.guardEnv?.(env);
  const databaseUrl = (
    await createScriptSecretStore().getRequired('DATABASE_URL')
  ).readSecretValue();
  if (!isProductionEnv(env)) {
    await assertNonProdDatabaseUrlForTooling(databaseUrl, {
      surface: args.surface,
      secretsEnv: env.env,
    });
  }
  return { databaseUrl, env };
}
