import { IDP_PROVIDER_LABEL } from '@platform/sign-in-inhouse-shared/provider-label';
import {
  idpAccounts,
  idpEmailLinks,
  idpLinkTickets,
  idpOauthStates,
  idpPendingLinks,
  idpSessions,
  idpUsers,
} from '@platform/sign-in-inhouse-shared/tables';
import { hashAuthSecret } from '@platform/sign-in-inhouse-shared/token-hash';
import type { AuthServerPort } from '@platform/sign-in-shared/auth-server-port';
import type { AuthUser } from '@platform/sign-in-shared/auth-user';
import {
  LINKED_SESSION_SUBSCRIPTION_LIMIT,
  skipsLinkedSubscriptionPrefetch,
  stashLinkedSubscriptionRead,
} from '@platform/sign-in-shared/linked-subscription-prefetch';
import type {
  LinkedSessionAccount,
  VerifiedSession,
} from '@platform/sign-in-shared/verified-session';
import type { Clock } from '@platform/clock-shared/types';
import type {
  SqlClient,
  SqlTx,
} from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import type { CreateId } from '@platform/uuid-shared/create-id';
import { identityJson } from './identity-handlers';
import { IdentityRepository } from './identity-repository';
import { IdpRepository, isLive } from './idp-repository';
import {
  isSyntheticMonitor,
  monitorTokenMatches,
  type SyntheticMonitorConfig,
} from './synthetic-monitor';

const ERASED_WITH_AN_ACCOUNT = [
  idpUsers,
  idpEmailLinks,
  idpSessions,
  idpAccounts,
  idpLinkTickets,
  idpPendingLinks,
  idpOauthStates,
].map((table) => table.name);

export type LinkedSessionPrefetchHook = (
  tx: Pick<SqlClient, 'query'>,
  session: { readonly tokenHash: string; readonly provider: string }
) => void;

export type CreateAuthServerAdapterDeps = {
  readonly getSql: () => SqlClient;
  readonly clock: Clock;
  readonly createId: CreateId;
  readonly secret: string;
  readonly syntheticMonitor?: SyntheticMonitorConfig;
  readonly linkAppAccount?: boolean;
  readonly onLinkedSessionPrefetch?: LinkedSessionPrefetchHook;
};

type LinkedSessionRow = {
  readonly created_at: string;
  readonly user_id: string;
  readonly expires_at: string;
  readonly email: string | null;
  readonly account_id: string | null;
  readonly account_deleted_at: string | null;
  readonly population_address: number | string | boolean | null;
};

function flagIsSet(flag: LinkedSessionRow['population_address']): boolean {
  return flag === true || flag === 1 || flag === '1' || flag === 't';
}

function linkedAccountFrom(row: LinkedSessionRow): LinkedSessionAccount | null {
  const accountId = row.account_id;
  if (accountId === null) return null;
  if (accountId.length === 0 || row.account_deleted_at !== null) {
    return { accountId, deleted: true, populationAddress: false };
  }
  const populationAddress =
    isSyntheticMonitor(row.user_id) || row.email === null
      ? false
      : flagIsSet(row.population_address);
  return { accountId, deleted: false, populationAddress };
}

function startLinkedSubscriptionPrefetch(
  tx: Pick<SqlClient, 'query'>,
  tokenHash: string
): void {
  const subscriptions = tx.query(sql<Record<string, unknown>>`
    SELECT b.*
    FROM billing_subscriptions b
    WHERE b.account_id = (
      SELECT ea.user_id
      FROM idp_sessions s
      INNER JOIN idp_users u ON u.id = s.user_id
      LEFT JOIN auth_external_accounts ea
        ON ea.provider = ${IDP_PROVIDER_LABEL}
       AND ea.external_id = s.user_id
      LEFT JOIN auth_users au ON au.id = ea.user_id
      WHERE s.token_hash = ${tokenHash}
        AND s.deleted_at IS NULL
        AND u.deleted_at IS NULL
      ORDER BY s.id, ea.id, au.id
      LIMIT 1
    )
    ORDER BY b.updated_at DESC NULLS LAST, b.id ASC
    LIMIT ${LINKED_SESSION_SUBSCRIPTION_LIMIT}
  `);
  void subscriptions.catch(() => undefined);
  stashLinkedSubscriptionRead(tx, subscriptions);
}

async function verifyLinkedSession(
  deps: CreateAuthServerAdapterDeps,
  token: string,
  tx?: Pick<SqlClient, 'query'>
): Promise<VerifiedSession | null> {
  const tokenHash = hashAuthSecret(deps.secret, token);
  const db = tx ?? deps.getSql();
  if (tx !== undefined && !skipsLinkedSubscriptionPrefetch(tx)) {
    startLinkedSubscriptionPrefetch(tx, tokenHash);
  }
  const rowsP = db.query(sql<LinkedSessionRow>`
    SELECT s.created_at, s.user_id, s.expires_at, u.email,
           ea.user_id AS account_id,
           au.deleted_at AS account_deleted_at,
           CASE WHEN p.id IS NULL THEN 0 ELSE 1 END AS population_address
    FROM idp_sessions s
    INNER JOIN idp_users u ON u.id = s.user_id
    LEFT JOIN auth_external_accounts ea
      ON ea.provider = ${IDP_PROVIDER_LABEL}
     AND ea.external_id = s.user_id
    LEFT JOIN auth_users au ON au.id = ea.user_id
    LEFT JOIN population_users p ON p.email = u.email
    WHERE s.token_hash = ${tokenHash}
      AND s.deleted_at IS NULL
      AND u.deleted_at IS NULL
    ORDER BY s.id, ea.id, au.id
    LIMIT 1
  `);
  if (tx !== undefined) {
    deps.onLinkedSessionPrefetch?.(tx, {
      tokenHash,
      provider: IDP_PROVIDER_LABEL,
    });
  }
  const rows = await rowsP;
  const row = rows[0];
  if (row === undefined || !isLive(row.expires_at, deps.clock.now())) {
    return null;
  }
  return {
    synthetic: isSyntheticMonitor(row.user_id),
    externalUserId: row.user_id,
    accountId: null,
    email: row.email,
    expiresAt: new Date(row.expires_at),
    authenticatedAt: new Date(row.created_at),
    linkedAccount: linkedAccountFrom(row),
  };
}

function repository(
  deps: CreateAuthServerAdapterDeps,
  tx: SqlTx = deps.getSql()
): IdpRepository {
  return new IdpRepository(tx, deps.clock, deps.createId, deps.secret);
}

async function verifySessionToken(
  deps: CreateAuthServerAdapterDeps,
  token: string,
  tx?: Pick<SqlClient, 'query'>
): Promise<VerifiedSession | null> {
  if (token.length === 0) return null;
  if (deps.linkAppAccount === true) return verifyLinkedSession(deps, token, tx);
  const found = await repository(deps).findSessionByToken(token);
  if (found === null) return null;
  return {
    synthetic: isSyntheticMonitor(found.user.id),
    externalUserId: found.user.id,
    accountId: null,
    email: found.user.email,
    expiresAt: new Date(found.session.expires_at),
    authenticatedAt: new Date(found.session.created_at),
  };
}

async function getUser(
  deps: CreateAuthServerAdapterDeps,
  externalUserId: string,
  tx: SqlTx = deps.getSql()
): Promise<AuthUser | null> {
  const [user, identities] = await Promise.all([
    repository(deps, tx).findUserById(externalUserId),
    new IdentityRepository(tx, deps.clock, deps.createId).listForUser(
      externalUserId
    ),
  ]);
  if (user === null) return null;
  return {
    externalUserId: user.id,
    email: user.email,
    displayName: user.name,
    avatarUrl: user.image,
    identities: identities.map(identityJson),
  };
}

export function createAuthServerAdapter(
  deps: CreateAuthServerAdapterDeps
): AuthServerPort {
  return {
    provider: IDP_PROVIDER_LABEL,
    erasableTables: ERASED_WITH_AN_ACCOUNT,
    verifySessionToken: (token, tx) => verifySessionToken(deps, token, tx),
    getUser: (externalUserId, tx) => getUser(deps, externalUserId, tx),
    ...(deps.syntheticMonitor === undefined
      ? {}
      : {
          isSyntheticMonitorCredential: (presented: string) =>
            Promise.resolve(
              monitorTokenMatches(deps.secret, deps.syntheticMonitor, presented)
            ),
        }),
    deleteUser: async (externalUserId, tx) => {
      await tx.run(
        sql`DELETE FROM idp_users WHERE idp_users.id = ${externalUserId}`
      );
      await tx.run(sql`
        DELETE FROM idp_email_links WHERE idp_email_links.email IN (
          SELECT provider_user_id FROM idp_accounts
          WHERE user_id = ${externalUserId} AND provider = ${'email'}
        )
      `);
      await tx.run(
        sql`DELETE FROM idp_sessions WHERE idp_sessions.user_id = ${externalUserId}`
      );
      await tx.run(
        sql`DELETE FROM idp_accounts WHERE idp_accounts.user_id = ${externalUserId}`
      );
      await tx.run(
        sql`DELETE FROM idp_link_tickets WHERE idp_link_tickets.user_id = ${externalUserId}`
      );
      await tx.run(
        sql`DELETE FROM idp_pending_links WHERE idp_pending_links.target_user_id = ${externalUserId}`
      );
      await tx.run(
        sql`DELETE FROM idp_oauth_states WHERE idp_oauth_states.user_id = ${externalUserId} OR idp_oauth_states.link_user_id = ${externalUserId}`
      );
    },
  };
}
