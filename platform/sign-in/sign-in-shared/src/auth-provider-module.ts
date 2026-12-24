import { assert } from '@platform/assert-shared/singleton';
import type { Clock } from '@platform/clock-shared/types';
import type { HttpClient } from '@platform/http-client-shared/types';
import type {
  SqlClient,
  SqlTx,
} from '@platform/sql-client-shared/interface';
import type { PostgresDbScope } from '@platform/sql-client-shared/postgres-db-scope';
import type { CreateId } from '@platform/uuid-shared/create-id';
import type { AuthServerPort } from './auth-server-port';
import type { OauthProviderId, SignInMethodId } from './sign-in-method';

export type ReleasedProviderToken = {
  readonly provider: OauthProviderId;
  readonly refreshToken: string;
};

export type ProviderTokenRevocation = 'revoked' | 'rejected' | 'unavailable';

export type AfterUserChangeCommitted = () => Promise<void>;

export type AuthProviderEnv = {
  readonly readSecret: (name: string) => Promise<string | null>;
  readonly isProduction: boolean;
  readonly apiOrigin: string;
  readonly apiPathPrefix: string;
  readonly clientOrigins: readonly string[];
  readonly clientSchemes: readonly string[];
  readonly clock: Clock;
  readonly createId: CreateId;
  readonly http: HttpClient;
  readonly getSql: () => SqlClient;
  readonly onUserChanged: (
    externalUserId: string,
    tx: SqlTx
  ) => Promise<AfterUserChangeCommitted>;
  readonly onProviderTokenReleased: (
    released: ReleasedProviderToken,
    tx: SqlTx
  ) => Promise<void>;
};

type AuthProviderHandler = {
  readonly pathPrefix: string;
  fetch(request: Request): Promise<Response>;
};

export type AuthProvider = {
  readonly server: AuthServerPort;
  readonly signInMethods: readonly SignInMethodId[];
  readonly handler?: AuthProviderHandler;
  revokeProviderToken(
    released: ReleasedProviderToken
  ): Promise<ProviderTokenRevocation>;
};

export type AuthProviderModule = {
  readonly provider: string;
  create(env: AuthProviderEnv): Promise<AuthProvider>;
  reconcilePostgres?(args: {
    readonly sqlClient: SqlClient;
    readonly dbScope: PostgresDbScope;
  }): Promise<void>;
};

export class AuthProviderConfigError extends Error {
  constructor(provider: string, message: string) {
    assert.nonEmptyString(
      provider,
      'auth provider config error requires a non-empty provider'
    );
    assert.nonEmptyString(
      message,
      'auth provider config error requires a non-empty message'
    );
    super(`auth provider ${provider}: ${message}`);
    this.name = 'AuthProviderConfigError';
  }
}
