import sql from '@pkgs/sql-root-shared-ts/sql';
import { sessionUserOf } from './checks';
import type { AuthSurface } from './types';

export async function signedInUser(
  s: AuthSurface,
  clientId: string
): Promise<string | null> {
  const actor = s.clients.get(clientId);
  return actor === undefined ? null : await sessionUserOf(s, actor);
}

export function lastOutcome(s: AuthSurface, clientId: string) {
  return s.clients.get(clientId)?.last ?? null;
}

export async function identitiesOf(s: AuthSurface, clientId: string) {
  const actor = s.clients.get(clientId);
  if (actor === undefined) return [];
  return await actor.port.listIdentities().catch(() => []);
}

export function awaitingProof(s: AuthSurface, clientId: string): boolean {
  return (s.clients.get(clientId)?.pendingLink ?? null) !== null;
}

export type AccountOnRecord = {
  readonly id: string;
  readonly methods: readonly {
    readonly provider: string;
    readonly email: string | null;
  }[];
};

export async function accountsOnRecord(
  s: AuthSurface
): Promise<AccountOnRecord[]> {
  const users = await s.store.sql.query(sql<{ id: string }>`
    SELECT id FROM idp_users ORDER BY created_at, id
  `);
  const rows = await s.store.sql.query(sql<{
    user_id: string;
    provider: string;
    email: string | null;
  }>`
    SELECT user_id, provider, email FROM idp_accounts
    ORDER BY provider, provider_user_id
  `);
  return users.map(({ id }) => ({
    id,
    methods: rows
      .filter((row) => row.user_id === id)
      .map(({ provider, email }) => ({ provider, email })),
  }));
}
