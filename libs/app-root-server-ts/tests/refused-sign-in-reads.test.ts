import { expect, test } from 'bun:test';
import { resolveSaveAuth } from '@libs/app-root-server-ts/resolve-save-auth';
import { apiRequestAsyncLocalStorage } from '@libs/app-root-shared-ts/request-scope';
import { SessionAuth } from '@libs/auth-shared-ts/session-middleware';
import { ObjectStoreImplInMemory } from '@pkgs/object-store-root-shared-ts/impl-in-memory';
import { RecordSecretStore } from '@pkgs/secret-store-shared-ts/record-secret-store';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { createHarnessAdapters } from '@pkgs/uuid-shared-ts/harness-adapters';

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

function signIn(sqlClient: SqlClient): Promise<unknown> {
  const ports = createHarnessAdapters({ seed: 1 });
  const request = new Request('https://api.example.test/query', {
    headers: { 'x-anon-id': DEVICE_ID },
  });
  return apiRequestAsyncLocalStorage.run(
    {
      ...ports,
      sqlClient,
      sessionAuth: new SessionAuth(NO_AUTH_SERVER, ports),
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
