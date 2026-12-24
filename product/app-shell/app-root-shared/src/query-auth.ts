import type { SyncActor } from '@product/auth-shared/auth-context';
import { appAuth, syncActorOf } from '@product/auth-shared/auth-context';
import { ANON_ID_HEADER } from '@product/auth-shared/session-middleware';
import { assert } from '@platform/assert-shared/singleton';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { AuthErrorBody } from '@platform/sync-engine-shared/v2';
import { isUuid } from '@platform/uuid-shared/uuid';

import { apiRequestAsyncLocalStorage } from './request-scope';

export type SessionReplayAuth = SyncActor;

export async function resolveSessionReplayAuth(
  request: Request,
  sql?: SqlClient
): Promise<SessionReplayAuth | AuthErrorBody> {
  const requestStore = apiRequestAsyncLocalStorage.getStore();
  assert.defined(requestStore, 'query/mutations: request store missing');
  const deviceId = request.headers.get(ANON_ID_HEADER)?.trim();
  if (!isUuid(deviceId)) return { error: 'auth', reason: 'expired' };
  const authorization = request.headers.get('Authorization');
  if (
    authorization?.startsWith('Bearer ') &&
    authorization.slice(7).trim() === ''
  )
    return { error: 'auth', reason: 'expired' };
  const ctx = await requestStore.sessionAuth.resolveAuthContext(
    sql ?? requestStore.sqlClient,
    request,
    sql !== undefined
  );
  if (ctx['accountDeleted'] === true)
    return {
      error: 'auth',
      reason: 'revoked',
      message: 'Sign in again because this account was deleted.',
    };
  const auth = appAuth(ctx);
  if (auth === null || auth.deviceId === '' || auth.myId.length === 0) {
    return { error: 'auth', reason: 'expired' };
  }
  return syncActorOf(auth);
}
