import type { createAuthServerAdapter } from '@platform/sign-in-inhouse-server/create-auth-server-adapter';
import type { EmailInboxEmulator } from '@platform/sign-in-inhouse-server/email-inbox-emulator';
import type { PasskeyKeychainEmulator } from '@platform/sign-in-inhouse-server/passkey-keychain-emulator';
import type { BearerTokenStore } from '@platform/sign-in-inhouse-shared/bearer-token-store';
import type { AuthClientPort } from '@platform/sign-in-shared/auth-client-port';
import type {
  OauthProviderId,
  SignInMethodId,
} from '@platform/sign-in-shared/sign-in-method';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import type { AuthModel } from './model';
import type { AuthIdps } from './providers';

export type AuthFabric = 'emulates-sqlite' | 'emulates-postgres';

export type ProviderAnswers = {
  readonly email: string;
  readonly consent: 'allow' | 'deny';
  readonly emailChoice: 'share' | 'hide';
};

export type ActorOutcome =
  | { readonly kind: 'ok' }
  | { readonly kind: 'error'; readonly code: string }
  | { readonly kind: 'link_required'; readonly token: string }
  | { readonly kind: 'failed'; readonly message: string };

export type ActorState = {
  readonly id: string;
  readonly port: AuthClientPort;
  readonly bearerStore: BearerTokenStore;
  readonly keychain: PasskeyKeychainEmulator;
  unlocks: PasskeyKeychainEmulator;
  signedWith: string | null;
  online: boolean;
  answers: ProviderAnswers;
  pendingLink: {
    readonly token: string;
    readonly providers: readonly OauthProviderId[];
    readonly emails: readonly string[];
  } | null;
  last: ActorOutcome | null;
  offered: readonly SignInMethodId[] | null;
  ticket: { readonly bearer: string; readonly expiresAtMs: number } | null;
  bearer: string | null;
};

export type AuthStore = {
  readonly fabric: AuthFabric;
  readonly sql: SqlClient;
  readonly inbox: EmailInboxEmulator;
  readonly mail: { available: boolean };
  readonly server: ReturnType<typeof createAuthServerAdapter>;
  readonly idps: AuthIdps;
  readonly appleClientId: string;
  readonly fetch: (path: string, init?: RequestInit) => Promise<Response>;
  readonly wire: (url: string, init?: RequestInit) => Promise<Response>;
  readonly restart: () => Promise<void>;
};

export type AuthSurface = {
  readonly session: Session;
  readonly store: AuthStore;
  readonly clients: ReadonlyMap<string, ActorState>;
  readonly model: AuthModel;
  readonly violations: string[];
  readonly directory: Record<OauthProviderId, readonly string[]>;
  lastStatus: number | null;
};

export function requireActor(
  actors: ReadonlyMap<string, ActorState>,
  id: string
): ActorState {
  const actor = actors.get(id);
  if (actor === undefined) {
    throw new Error(`auth system: no actor ${id}`);
  }
  return actor;
}
