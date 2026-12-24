import { IdentityLinker } from '@platform/sign-in-inhouse-server/identity-linker';
import { IdpRepository } from '@platform/sign-in-inhouse-server/idp-repository';
import { INHOUSE_AUTH_SECRET } from '@platform/sign-in-inhouse-server/inhouse-auth-config';
import { INHOUSE_AUTH_PROVIDER } from '@platform/sign-in-inhouse-server/inhouse-auth-provider';
import type { ProviderIdentity } from '@platform/sign-in-inhouse-server/provider-identity';
import type { AuthServerContractHarness } from '@platform/sign-in-shared/auth-server-contract';
import { describeAuthServerContract } from '@platform/sign-in-shared/auth-server-contract';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { SqlClientImplEmulatesPostgres } from '@platform/sql-client-postgres-server/impl-emulates-postgres';
import { createPostgresDbScope } from '@platform/sql-client-shared/postgres-db-scope';
import { createHarnessIds } from '@platform/uuid-shared/seeded-create-id';

const SECRET = 'contract-secret-contract-secret-contract';
const SESSION_LIFETIME_MS = 365 * 24 * 60 * 60 * 1000;

const SECRETS: Readonly<Record<string, string>> = {
  [INHOUSE_AUTH_SECRET.secret]: SECRET,
  [INHOUSE_AUTH_SECRET.googleClientId]: 'contract-client',
  [INHOUSE_AUTH_SECRET.googleClientSecret]: 'contract-client-secret',
  [INHOUSE_AUTH_SECRET.googleIdpOrigin]: 'https://idp.contract.example',
};

type ContractPerson = Parameters<AuthServerContractHarness['signIn']>[0];

function contractIdentity(person: ContractPerson): ProviderIdentity {
  return {
    provider: person.provider,
    providerUserId: person.subject,
    email: person.email,
    emailVerified: true,
    isPrivateEmail: false,
    name: person.name,
    picture: null,
    accessToken: null,
    refreshToken: null,
  };
}

async function openInhouseHarness(): Promise<AuthServerContractHarness> {
  const sqlClient = SqlClientImplEmulatesPostgres.open({ seed: 1 });
  await INHOUSE_AUTH_PROVIDER.reconcilePostgres?.({
    sqlClient,
    dbScope: createPostgresDbScope('public'),
  });
  const { clock } = createHarnessClock({ startMs: Date.UTC(2026, 0, 1) });
  const { createId } = createHarnessIds(1);
  const provider = await INHOUSE_AUTH_PROVIDER.create({
    readSecret: (name) => Promise.resolve(SECRETS[name] ?? null),
    isProduction: false,
    apiOrigin: 'https://api.contract.example',
    apiPathPrefix: '/api',
    clientOrigins: ['https://app.contract.example'],
    clientSchemes: ['myapp'],
    clock,
    createId,
    http: {
      fetch: () => Promise.reject(new Error('contract: no outbound HTTP')),
    },
    getSql: () => sqlClient,
    onUserChanged: () => Promise.resolve(() => Promise.resolve()),
    onProviderTokenReleased: () => Promise.resolve(),
  });
  const repo = new IdpRepository(sqlClient, clock, createId, SECRET);
  return {
    module: INHOUSE_AUTH_PROVIDER,
    provider,
    signIn: async (person) => {
      const identity = contractIdentity(person);
      const outcome = await sqlClient.transaction(
        async (tx) =>
          await new IdentityLinker(tx, {
            clock,
            createId,
            secret: SECRET,
          }).signIn(identity, null)
      );
      if (outcome.kind !== 'signed_in') {
        throw new Error(`contract: sign-in ended ${outcome.kind}`);
      }
      const session = await repo.createSession(outcome.userId);
      return { token: session.token, externalUserId: outcome.userId };
    },
    signOut: (session) => repo.deleteSessionByToken(session.token),
    expireSessions: () => {
      clock.advance(SESSION_LIFETIME_MS);
      return Promise.resolve();
    },
    close: () => sqlClient.disconnect(),
  };
}

describeAuthServerContract('in-house IdP', openInhouseHarness);
