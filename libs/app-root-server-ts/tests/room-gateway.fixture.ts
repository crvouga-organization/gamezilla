import type { ApiRequestAsyncStore } from '@libs/app-root-shared-ts/request-scope';
import { buildAppAuthContext } from '@libs/auth-shared-ts/auth-context';
import { SessionAuth } from '@libs/auth-shared-ts/session-middleware';
import { AUTH_TABLES } from '@libs/auth-shared-ts/tables';
import type { AuthServerPort } from '@pkgs/auth-root-shared-ts/auth-server-port';
import { registerTables } from '@pkgs/db-schema-root-shared-ts/register-tables';
import { reconcileSqliteSchema } from '@pkgs/db-schema-sqlite-shared-ts/reconcile-sqlite-schema';
import { RecordSecretStore } from '@pkgs/secret-store-shared-ts/record-secret-store';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { SqlClientImplBunSqlite } from '@pkgs/sql-client-sqlite-root-server-ts/impl-bun-sqlite';
import {
  createHarnessAdapters,
  type HarnessAdapters,
} from '@pkgs/uuid-shared-ts/harness-adapters';

export const INSTALL_ID = '0b6f6a52-5f0e-4a39-9d1c-2f7f3f1f7a10';
export const ACCOUNT_ID = '68148fea-7fbd-4134-ae05-4b35fbfa1bcb';
export const SESSION_BEARER = 'session-bearer-secret';

export function recordingRoomHost() {
  const forwarded: Request[] = [];
  const names: string[] = [];
  return {
    forwarded,
    names,
    ROOM: {
      idFromName: (name: string) => {
        names.push(name);
        return { name };
      },
      get: () => ({
        fetch: (request: Request) => {
          forwarded.push(request);
          return Promise.resolve(new Response(null, { status: 200 }));
        },
      }),
    },
  };
}

function unused(): never {
  throw new Error('port is not used by the room gateway');
}

export const unusedSqlClient: SqlClient = {
  connect: unused,
  disconnect: unused,
  query: unused,
  run: unused,
  transaction: unused,
  prepare: unused,
};

const unusedPorts: Pick<ApiRequestAsyncStore, 'objectStore' | 'kv' | 'http'> = {
  objectStore: {
    get: unused,
    put: unused,
    head: unused,
    delete: unused,
    deleteMany: unused,
    getUri: unused,
    listKeys: unused,
    withPrefix: unused,
  },
  kv: { get: unused, put: unused, zap: unused, tx: unused },
  http: { fetch: unused },
};

export const NO_BEARER_AUTH_SERVER: AuthServerPort = {
  provider: 'room-gateway-test',
  verifySessionToken: () => Promise.resolve(null),
  getUser: () => Promise.resolve(null),
  deleteUser: () => Promise.resolve(),
};

export function requestStore(
  time: HarnessAdapters,
  sqlClient: SqlClient,
  sessionAuth: SessionAuth
): ApiRequestAsyncStore {
  return {
    ...unusedPorts,
    secretStore: new RecordSecretStore({ AUTH_SECRET: 'a'.repeat(48) }),
    sqlClient,
    sessionAuth,
    clock: time.clock,
    timers: time.timers,
    createId: time.createId,
  };
}

export class TrackingSessionAuth extends SessionAuth {
  readonly bearers: (string | null)[] = [];

  override resolveAuthContext(
    _db: SqlClient,
    request: Request
  ): Promise<Readonly<Record<string, unknown>>> {
    return new Promise<Readonly<Record<string, unknown>>>((resolve) => {
      const bearer = request.headers.get('Authorization');
      this.bearers.push(bearer);
      if (bearer !== `Bearer ${SESSION_BEARER}`) {
        resolve({});
        return;
      }
      resolve(
        buildAppAuthContext({
          deviceId: INSTALL_ID,
          accountId: ACCOUNT_ID,
          myId: ACCOUNT_ID,
        })
      );
    });
  }
}

export async function withTicketFixture(
  body: (fixture: {
    store: ApiRequestAsyncStore;
    time: HarnessAdapters;
    auth: TrackingSessionAuth;
  }) => Promise<void>
): Promise<void> {
  const time = createHarnessAdapters({ seed: 1, startMs: 1_000 });
  const auth = new TrackingSessionAuth(NO_BEARER_AUTH_SERVER, time);
  const db = SqlClientImplBunSqlite.openMemory();
  await db.connect();
  try {
    await reconcileSqliteSchema(db, registerTables(AUTH_TABLES));
    await body({ time, auth, store: requestStore(time, db, auth) });
  } finally {
    await db.disconnect();
  }
}
