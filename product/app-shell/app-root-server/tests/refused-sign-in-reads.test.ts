import { expect, test } from 'bun:test';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { RecordSecretStore } from '@platform/secret-store-shared/record-secret-store';
import type { AuthServerPort } from '@platform/sign-in-shared/auth-server-port';
import { skipsLinkedSubscriptionPrefetch } from '@platform/sign-in-shared/linked-subscription-prefetch';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import {
  requestReadSharing,
  withScopedRequestCache,
} from '@platform/sql-client-shared/statement-cache';
import { createHarnessAdapters } from '@platform/uuid-shared/harness-adapters';
import { resolveSaveAuth } from '@product/app-root-server/resolve-save-auth';
import { apiRequestAsyncLocalStorage } from '@product/app-root-shared/request-scope';
import { SessionAuth } from '@product/auth-shared/session-middleware';

const DEVICE_ID = '11111111-1111-4111-8111-111111111111';
const NO_AUTH_SERVER = {
  provider: 'none',
  verifySessionToken: () => Promise.resolve(null),
  getUser: () => Promise.resolve(null),
  deleteUser: () => Promise.resolve(),
};

function unused(): never {
  throw new Error('signing in does not need this');
}

function nextTurn(): Promise<void> {
  return new Promise((done) => {
    setImmediate(done);
  });
}

function failingDatabase(): SqlClient {
  const refuse = async (text: string): Promise<never> => {
    if (!text.includes('client_config')) {
      await nextTurn();
      await nextTurn();
    }
    throw new Error('the database is gone');
  };
  return {
    connect: () => Promise.resolve(),
    disconnect: () => Promise.resolve(),
    prepare: unused,
    query: (q) => refuse(q.sql),
    run: (q) => refuse(q.sql),
    transaction: unused,
  };
}

function emptyDatabase(statements: string[]): SqlClient {
  return {
    ...failingDatabase(),
    query: async (q) => {
      statements.push(q.sql);
      return [];
    },
  };
}

function signIn(
  sqlClient: SqlClient,
  authServer: AuthServerPort = NO_AUTH_SERVER
): Promise<unknown> {
  const ports = createHarnessAdapters({ seed: 1 });
  const request = new Request('https://api.example.test/query', {
    method: 'POST',
    headers: { 'x-anon-id': DEVICE_ID, authorization: 'Bearer token' },
  });
  return apiRequestAsyncLocalStorage.run(
    {
      ...ports,
      sqlClient,
      sessionAuth: new SessionAuth(authServer, ports),
      objectStore: new ObjectStoreImplInMemory(),
      kv: { get: unused, put: unused, zap: unused, tx: unused },
      secretStore: new RecordSecretStore({}),
      http: { fetch: unused },
    },
    () => resolveSaveAuth(request, sqlClient)
  );
}

test('when the database is gone the request fails once and leaves no failure that nobody hears', async () => {
  const unheard: unknown[] = [];
  const hear = (reason: unknown) => unheard.push(reason);
  process.on('unhandledRejection', hear);
  try {
    const failure = await signIn(failingDatabase()).then(
      () => null,
      (error: unknown) => error
    );
    await nextTurn();
    expect(String(failure)).toContain('the database is gone');
    expect(unheard).toEqual([]);
  } finally {
    process.off('unhandledRejection', hear);
  }
});

test.each([
  ['matchmakingStats', false],
  ['userAchievements', true],
  ['userProfileView', true],
])(
  'subscription is read while signing in only for a query that uses it: %s',
  async (name, used) => {
    const statements: string[] = [];
    const db = withScopedRequestCache(emptyDatabase(statements));
    requestReadSharing.setBatchQueryNames(db, new Set([name]));
    const skipped: boolean[] = [];
    await signIn(db, {
      ...NO_AUTH_SERVER,
      verifySessionToken: async (_token, sql) => {
        skipped.push(sql !== undefined && skipsLinkedSubscriptionPrefetch(sql));
        return null;
      },
    });
    expect(statements.some((text) => text.includes('client_config'))).toBe(
      used
    );
    expect(skipped).toEqual([!used]);
  }
);
