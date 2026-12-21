import { resolveSessionReplayAuth } from '@libs/app-root-shared-ts/query-auth';
import { ANON_ID_HEADER } from '@libs/auth-shared-ts/session-middleware';
import {
  readAccessConfig,
  rememberSignedInAccountSubscriptions,
} from '@libs/permissions-shared-ts/read-access';
import {
  enableLinkedAccountPrivacyPrefetch,
  rememberPrefetchedAccountPrivacy,
  takeLinkedAccountPrivacyRead,
} from '@pkgs/auth-root-shared-ts/linked-account-privacy-prefetch';
import { takeLinkedSubscriptionRead } from '@pkgs/auth-root-shared-ts/linked-subscription-prefetch';
import {
  enableLinkedPopulationOwnershipPrefetch,
  rememberPrefetchedPopulationOwnership,
  takeLinkedPopulationOwnershipLock,
} from '@pkgs/auth-root-shared-ts/population-ownership-prefetch';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { isAuthErrorBody } from '@pkgs/sync-engine-server-ts/auth-error';
import type { SyncAppAuth } from '@pkgs/sync-engine-server-ts/sync-app-auth';
import type { AuthErrorBody } from '@pkgs/sync-engine-shared-ts/v2';
import { isUuid } from '@pkgs/uuid-shared-ts/uuid';

export type ResolveSaveAuthOptions = {
  readonly prefetchAccountPrivacy?: boolean;
  readonly prefetchPopulationOwnership?: boolean;
};

function isMutationsSaveRequest(request: Request): boolean {
  if (request.method !== 'POST') return false;
  try {
    return new URL(request.url).pathname.endsWith('/mutations');
  } catch {
    return false;
  }
}

function hasBearerToken(request: Request): boolean {
  const header = request.headers.get('Authorization');
  return (
    header !== null &&
    header.startsWith('Bearer ') &&
    header.slice('Bearer '.length).trim().length > 0
  );
}

function startGuestAccountPrivacyPrefetch(
  db: SqlClient,
  request: Request
): Promise<readonly Record<string, unknown>[]> | undefined {
  const deviceId = request.headers.get(ANON_ID_HEADER)?.trim();
  if (!isUuid(deviceId)) return undefined;
  const read = db.query(sql<Record<string, unknown>>`
    SELECT pap.deletion_at
    FROM auth_devices d
    INNER JOIN profile_account_privacy pap ON pap.owner_id = d.user_id
    WHERE d.id = ${deviceId}
      AND d.deleted_at IS NULL
    LIMIT 1
  `);
  void read.catch(() => undefined);
  return read;
}

function prepareAccountPrivacyPrefetch(
  request: Request,
  db: SqlClient | undefined,
  options: ResolveSaveAuthOptions | undefined
): Promise<readonly Record<string, unknown>[]> | undefined {
  if (
    options?.prefetchAccountPrivacy !== true ||
    db === undefined ||
    !isMutationsSaveRequest(request)
  ) {
    return undefined;
  }
  if (hasBearerToken(request)) {
    enableLinkedAccountPrivacyPrefetch(db);
    return undefined;
  }
  return startGuestAccountPrivacyPrefetch(db, request);
}

function preparePopulationOwnershipPrefetch(
  request: Request,
  db: SqlClient | undefined,
  options: ResolveSaveAuthOptions | undefined
): void {
  if (
    options?.prefetchPopulationOwnership !== true ||
    db === undefined ||
    !isMutationsSaveRequest(request) ||
    !hasBearerToken(request)
  ) {
    return;
  }
  enableLinkedPopulationOwnershipPrefetch(db);
}

export async function resolveSaveAuth(
  request: Request,
  db?: SqlClient,
  options?: ResolveSaveAuthOptions
): Promise<SyncAppAuth | AuthErrorBody> {
  const config = db === undefined ? undefined : readAccessConfig(db);
  const guestPrivacy = prepareAccountPrivacyPrefetch(request, db, options);
  preparePopulationOwnershipPrefetch(request, db, options);
  const auth = await resolveSessionReplayAuth(request, db);
  if (config !== undefined) await config;
  const linkedPrivacy =
    db === undefined ? undefined : takeLinkedAccountPrivacyRead(db);
  const unclaimedPopulationLock =
    db === undefined ? undefined : takeLinkedPopulationOwnershipLock(db);
  if (db !== undefined && !isAuthErrorBody(auth)) {
    const subscriptions = takeLinkedSubscriptionRead(db);
    if (subscriptions !== undefined) {
      rememberSignedInAccountSubscriptions(db, auth, subscriptions);
    }
    rememberPrefetchedAccountPrivacy(db, auth, {
      linked: linkedPrivacy,
      guest: guestPrivacy,
    });
    rememberPrefetchedPopulationOwnership(db, auth, unclaimedPopulationLock);
  }
  return auth;
}
