import type { Clock } from '@platform/clock-shared/types';
import type { HttpClient } from '@platform/http-client-shared/types';
import type { AuthProviderEnv } from '@platform/sign-in-shared/auth-provider-module';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { CreateId } from '@platform/uuid-shared/create-id';
import type { EmailLinkDelivery } from './email-link-delivery';
import type { PasskeyRelyingParty } from './passkey-relying-party';
import type { OauthProviders, OauthProvidersConfig } from './registry';
import type { SyntheticMonitorConfig } from './synthetic-monitor';

type CreateAuthAppProviders = OauthProvidersConfig;

export type SignOutEvent = {
  readonly scope: 'session' | 'all';
  readonly userId: string | null;
  readonly token: string | null;
};

export type SignOutCallback = (event: SignOutEvent) => void | Promise<void>;

export type CreateAuthAppDeps = {
  readonly getSql: () => SqlClient;
  readonly clock: Clock;
  readonly createId: CreateId;
  readonly http: HttpClient;
  readonly secret: string;
  readonly sessionLifetimeMs?: number;
  readonly baseURL: string;
  readonly publicPathPrefix?: string;
  readonly trustedOrigins: readonly string[];
  readonly providers: CreateAuthAppProviders;
  readonly callbackOrigin?: string;
  readonly syntheticMonitor?: SyntheticMonitorConfig;
  readonly emailLinks?: EmailLinkDelivery;
  readonly passkeys?: PasskeyRelyingParty;
  readonly onUserChanged?: AuthProviderEnv['onUserChanged'];
  readonly onSignedOut?: SignOutCallback;
  readonly onProviderTokenReleased?: AuthProviderEnv['onProviderTokenReleased'];
};

export type AuthAppCtx = {
  readonly deps: CreateAuthAppDeps;
  readonly oauth: OauthProviders;
};
