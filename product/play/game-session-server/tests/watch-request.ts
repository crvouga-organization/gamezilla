import type { RoomServicePort } from '@platform/room-shared/room-service';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { apiRequestAsyncLocalStorage } from '@product/app-root-shared/request-scope';
import { buildAppAuthContext } from '@product/auth-shared/auth-context';
import { SessionAuth } from '@product/auth-shared/session-middleware';
import { matchWatchServer } from '@product/game-session-server/watch-match';

function unused(): never {
  throw new Error('The watcher reached an unrelated service');
}

class WatchSession extends SessionAuth {
  override async resolveAuthContext(_db: SqlClient, request: Request) {
    const header = request.headers.get('Authorization');
    if (!header) return {};
    const id = header === 'Bearer guest-session' ? 'guest-1' : 'outsider';
    return buildAppAuthContext({ deviceId: 'device', accountId: id, myId: id });
  }
}

export function watchRequest(
  sqlClient: SqlClient,
  rooms: Pick<RoomServicePort, 'read'>
) {
  const ctx = {
    getSqlClient: () => sqlClient,
    clock: { now: () => 0 },
    createId: unused,
    authServer: {
      provider: 'watch-test',
      verifySessionToken: unused,
      getUser: unused,
      deleteUser: unused,
    },
  };
  const router = matchWatchServer(rooms).routes?.(ctx);
  if (!router) throw new Error('Missing watch route');
  const store = {
    sqlClient,
    sessionAuth: new WatchSession(ctx.authServer, ctx),
    clock: ctx.clock,
    createId: unused,
    get timers(): never {
      return unused();
    },
    get objectStore(): never {
      return unused();
    },
    get kv(): never {
      return unused();
    },
    get secretStore(): never {
      return unused();
    },
    get http(): never {
      return unused();
    },
  };
  return (path: string, init?: RequestInit) =>
    apiRequestAsyncLocalStorage.run(store, () => router.request(path, init));
}
