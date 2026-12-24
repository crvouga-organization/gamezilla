import type { Clock } from '@platform/clock-shared/types';
import type { HttpClient } from '@platform/http-client-shared/types';
import type { SecretStore } from '@platform/secret-store-shared/interface';
import type {
  AfterUserChangeCommitted,
  AuthProvider,
  AuthProviderEnv,
  AuthProviderModule,
} from '@platform/sign-in-shared/auth-provider-module';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import type { CreateId } from '@platform/uuid-shared/create-id';
import { PRODUCT } from '@product/product-identity-shared/product-identity';
import type { DeploymentProtection } from './env';
import { requireRequestStore } from './request-scope';
import { ApiSecretName } from './secret-names';
import { resolveWebClientOrigin } from './web-client-origin';

export const API_PATH_PREFIX = '/api';

export const WEB_CLIENT_ORIGIN_BINDING = 'WEB_CLIENT_ORIGIN';

const WEB_CLIENT_APEX_ORIGIN_BINDING = 'WEB_CLIENT_APEX_ORIGIN';

async function readOptional(
  secretStore: SecretStore,
  name: string
): Promise<string | null> {
  const raw = (await secretStore.getOptional(name))?.readSecretValue();
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  return trimmed.length > 0 ? trimmed : null;
}

async function resolveApiOrigin(
  secretStore: SecretStore,
  apiUrlOverride: string | null
): Promise<string> {
  const override = apiUrlOverride?.trim() ?? '';
  const raw =
    override.length > 0
      ? override
      : (await secretStore.getRequired(ApiSecretName.apiUrl)).readSecretValue();
  return raw.replace(/\/$/, '');
}

export async function createAuthProvider(args: {
  readonly module: AuthProviderModule;
  readonly secretStore: SecretStore;
  readonly apiUrlOverride: string | null;
  readonly protection: DeploymentProtection;
  readonly clock: Clock;
  readonly createId: CreateId;
  readonly http: HttpClient;
  readonly onUserChanged: (
    externalUserId: string,
    tx: SqlTx
  ) => Promise<AfterUserChangeCommitted>;
  readonly onProviderTokenReleased: AuthProviderEnv['onProviderTokenReleased'];
}): Promise<AuthProvider> {
  const { secretStore } = args;
  const apiOrigin = await resolveApiOrigin(secretStore, args.apiUrlOverride);
  const webClientOrigin =
    (await readOptional(secretStore, WEB_CLIENT_ORIGIN_BINDING)) ??
    resolveWebClientOrigin(apiOrigin);
  const apexOrigin = await readOptional(
    secretStore,
    WEB_CLIENT_APEX_ORIGIN_BINDING
  );
  const auth: AuthProvider = await args.module.create({
    readSecret: (name) => readOptional(secretStore, name),
    isProduction: args.protection === 'production',
    apiOrigin,
    apiPathPrefix: API_PATH_PREFIX,
    clientOrigins: [
      webClientOrigin,
      ...(apexOrigin === null ? [] : [apexOrigin]),
    ],
    clientSchemes: [PRODUCT.external.deepLinkScheme],
    clock: args.clock,
    createId: args.createId,
    http: args.http,
    getSql: () => requireRequestStore().sqlClient,
    onUserChanged: args.onUserChanged,
    onProviderTokenReleased: args.onProviderTokenReleased,
  });
  return auth;
}
