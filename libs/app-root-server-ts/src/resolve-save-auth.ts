import { resolveSessionReplayAuth } from '@libs/app-root-shared-ts/query-auth';
import {
  readAccessConfig,
  rememberSignedInAccountSubscriptions,
} from '@libs/permissions-shared-ts/read-access';
import { takeLinkedSubscriptionRead } from '@pkgs/auth-root-shared-ts/linked-subscription-prefetch';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { isAuthErrorBody } from '@pkgs/sync-engine-server-ts/auth-error';
import type { SyncAppAuth } from '@pkgs/sync-engine-server-ts/sync-app-auth';
import type { AuthErrorBody } from '@pkgs/sync-engine-shared-ts/v2';

export async function resolveSaveAuth(
  request: Request,
  sql?: SqlClient
): Promise<SyncAppAuth | AuthErrorBody> {
  const config = sql === undefined ? undefined : readAccessConfig(sql);
  const auth = await resolveSessionReplayAuth(request, sql);
  if (config !== undefined) await config;
  if (sql !== undefined && !isAuthErrorBody(auth)) {
    const subscriptions = takeLinkedSubscriptionRead(sql);
    if (subscriptions !== undefined) {
      rememberSignedInAccountSubscriptions(sql, auth, subscriptions);
    }
  }
  return auth;
}
