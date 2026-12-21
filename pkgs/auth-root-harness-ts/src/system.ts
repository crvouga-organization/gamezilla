import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { defineProperty } from '@pkgs/harness-root-shared-ts/define-property';
import { defineRuntime } from '@pkgs/harness-root-shared-ts/define-runtime';
import { defineSystem } from '@pkgs/harness-root-shared-ts/define-system';
import { gen } from '@pkgs/harness-root-shared-ts/fast-check';
import { virtualTimeRuntime } from '@pkgs/harness-root-shared-ts/virtual-time-runtime';
import sql from '@pkgs/sql-root-shared-ts/sql';
import fc from 'fast-check';

import { AUTH_ACTIONS } from './actions';
import { startActor } from './actor';
import { sessionUserOf } from './checks';
import { authInvariantViolations } from './invariants';
import { createAuthModel } from './model';
import { startStore } from './nodes';
import { DIRECTORIES, emailOfEntry } from './providers';
import type { ActorState, AuthFabric, AuthSurface } from './types';

const MAX_RANGE_LENGTH = 1024;

function range(n: number): number[] {
  assert.nonNegativeInteger(n, 'range length must be a non-negative integer');
  assert.inRange(n, 0, MAX_RANGE_LENGTH, 'range length exceeds bound');
  return Array.from({ length: n }, (_, i) => i);
}

export type AuthArgs = {
  readonly fabric: AuthFabric;
  readonly clientCount: number;
};

const AUTH_ARGS: AuthArgs = {
  fabric: 'emulates-sqlite',
  clientCount: 2,
};

const arbAuthArgs = (): fc.Arbitrary<AuthArgs> =>
  fc.record({
    fabric: fc.constantFrom<AuthFabric>('emulates-sqlite', 'emulates-postgres'),
    clientCount: fc.integer({ min: 1, max: 3 }),
  });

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

export async function invariantViolations(s: AuthSurface): Promise<string[]> {
  return await authInvariantViolations(s);
}

const invariantsHold = defineProperty({
  name: 'invariants',
  check: async (s: AuthSurface) => {
    const violations = await authInvariantViolations(s);
    if (violations.length > 0) throw new Error(violations.join('\n'));
  },
});

export const auth = defineSystem<AuthSurface, AuthArgs>({
  name: 'auth.idp',
  args: AUTH_ARGS,
  sample: () => gen(arbAuthArgs()),
  async create(session, args): Promise<AuthSurface> {
    const store = await startStore(session.fork('store'), {
      fabric: args.fabric,
    });
    const clients = new Map<string, ActorState>(
      range(args.clientCount).map((i) => {
        const id = `c${String(i)}`;
        return [id, startActor({ id, store, session: session.fork(id) })];
      })
    );
    return {
      session,
      store,
      clients,
      model: createAuthModel(),
      violations: [],
      outcomes: {},
      directory: {
        google: DIRECTORIES.google.map((entry) =>
          emailOfEntry(entry, 'google')
        ),
        apple: DIRECTORIES.apple.map((entry) => emailOfEntry(entry, 'apple')),
      },
      fingerprint: null,
      lastStatus: null,
    };
  },
  runtimes: [
    defineRuntime({
      default: true,
      name: 'virtual',
      create: () => virtualTimeRuntime(),
    }),
  ],
  actions: [...AUTH_ACTIONS],
  properties: [invariantsHold],
});
