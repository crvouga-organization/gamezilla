import { identityKey } from '@platform/sign-in-inhouse-harness/model';
import { AUTH_SYSTEM_SECRET } from '@platform/sign-in-inhouse-harness/relying-party';
import type {
  ActorState,
  AuthStore,
} from '@platform/sign-in-inhouse-harness/types';
import { hashAuthSecret } from '@platform/sign-in-inhouse-shared/token-hash';
import sql from '@platform/sql-shared/sql';

export type Method = {
  readonly key: string;
  readonly row: string;
  readonly provider: string;
  readonly account: string;
  readonly email: string | null;
  readonly verified: boolean;
  readonly hidden: boolean;
  readonly forwarded: boolean;
};

export type Snapshot = {
  readonly atMs: number;
  readonly methods: ReadonlyMap<string, Method>;
  readonly accounts: ReadonlySet<string>;
  readonly open: ReadonlyMap<string, string>;
  readonly held: ReadonlyMap<string, string | null>;
  readonly retiring: ReadonlySet<string>;
  readonly stored: ReadonlyMap<string, string>;
};

export type ActKind =
  | 'prove'
  | 'connect'
  | 'recover'
  | 'separate'
  | 'remove'
  | 'sign-out'
  | 'sign-out-everywhere'
  | 'steal'
  | 'erase'
  | 'consent-ended'
  | 'apple-account-deleted'
  | 'repeated-notice'
  | 'other';

export type Act = {
  readonly kind: ActKind;
  readonly device: string | null;
  readonly from: string | null;
  readonly proves: string | null;
  readonly joins: string | null;
  readonly provider: string | null;
  readonly mail: string | null;
  readonly question: string | null;
  readonly code: string | null;
  readonly told: string | null;
};

export const NO_ACT: Act = {
  kind: 'other',
  device: null,
  from: null,
  proves: null,
  joins: null,
  provider: null,
  mail: null,
  question: null,
  code: null,
  told: null,
};

function isSet(flag: unknown): boolean {
  return flag === true || flag === 1 || flag === '1' || flag === 't';
}

export function hashOf(token: string): string {
  return hashAuthSecret(AUTH_SYSTEM_SECRET, token);
}

async function methodsStored(
  store: AuthStore
): Promise<ReadonlyMap<string, Method>> {
  const rows = await store.sql.query(sql<{
    id: string;
    provider: string;
    provider_user_id: string;
    user_id: string;
    email: string | null;
    email_verified: unknown;
    is_private_email: unknown;
    email_forwarding: unknown;
  }>`
    SELECT id, provider, provider_user_id, user_id, email, email_verified,
      is_private_email, email_forwarding
    FROM idp_accounts ORDER BY provider, provider_user_id
  `);
  return new Map(
    rows.map((row) => {
      const key = identityKey(row.provider, row.provider_user_id);
      return [
        key,
        {
          key,
          row: row.id,
          provider: row.provider,
          account: row.user_id,
          email: row.email,
          verified: isSet(row.email_verified),
          hidden: isSet(row.is_private_email),
          forwarded: isSet(row.email_forwarding),
        },
      ];
    })
  );
}

async function openSignIns(
  store: AuthStore,
  tokens: ReadonlySet<string>
): Promise<ReadonlyMap<string, string>> {
  const open = new Map<string, string>();
  for (const token of tokens) {
    const verified = await store.server.verifySessionToken(token);
    if (verified !== null) open.set(token, verified.externalUserId);
  }
  return open;
}

export async function takeSnapshot(args: {
  readonly store: AuthStore;
  readonly devices: ReadonlyMap<string, ActorState>;
  readonly known: Set<string>;
  readonly atMs: number;
}): Promise<Snapshot> {
  const { store, devices, known } = args;
  const held = new Map<string, string | null>();
  const retiring = new Set<string>();
  for (const [id, { bearerStore }] of devices) {
    const token = await bearerStore.read();
    held.set(id, token);
    if (token !== null) known.add(token);
    for (const waiting of await bearerStore.pendingRevocations()) {
      known.add(waiting);
      retiring.add(waiting);
    }
  }
  const accounts = await store.sql.query(
    sql<{ id: string }>`SELECT id FROM idp_users ORDER BY id`
  );
  const stored = await store.sql.query(
    sql<{
      token_hash: string;
      user_id: string;
    }>`SELECT token_hash, user_id FROM idp_sessions ORDER BY token_hash`
  );
  return {
    atMs: args.atMs,
    methods: await methodsStored(store),
    accounts: new Set(accounts.map(({ id }) => id)),
    open: await openSignIns(store, known),
    held,
    retiring,
    stored: new Map(stored.map((row) => [row.token_hash, row.user_id])),
  };
}

export function accountOn(
  { held, open }: Snapshot,
  device: string | null
): string | null {
  const token = device === null ? null : (held.get(device) ?? null);
  return token === null ? null : (open.get(token) ?? null);
}

export function methodsOf(
  { methods }: Snapshot,
  account: string
): readonly Method[] {
  return [...methods.values()].filter((method) => method.account === account);
}
