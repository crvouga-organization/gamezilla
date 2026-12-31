import {
  enableLinkedAccountPrivacyPrefetch,
  rememberPrefetchedAccountPrivacy,
  takeLinkedAccountPrivacyRead,
} from '@platform/sign-in-shared/linked-account-privacy-prefetch';
import {
  skipLinkedSubscriptionPrefetch,
  takeLinkedSubscriptionRead,
} from '@platform/sign-in-shared/linked-subscription-prefetch';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { requestReadSharing } from '@platform/sql-client-shared/statement-cache';
import sql from '@platform/sql-shared/sql';
import { isAuthErrorBody } from '@platform/sync-engine-server/auth-error';
import type { SyncAppAuth } from '@platform/sync-engine-server/sync-app-auth';
import type { AuthErrorBody } from '@platform/sync-engine-shared/v2';
import { isUuid } from '@platform/uuid-shared/uuid';
import { resolveSessionReplayAuth } from '@product/app-root-shared/query-auth';
import { ANON_ID_HEADER } from '@product/auth-shared/auth-context';
import { prefetchOwnExternalAccounts } from '@product/auth-shared/own-external-accounts-query';
import { prefetchSignInAccess } from '@product/permissions-server/decide-on-server';
import {
  readAccessConfig,
  rememberSignedInAccountSubscriptions,
} from '@product/permissions-shared/read-access';

export type ResolveSaveAuthOptions = {
  readonly prefetchAccountPrivacy?: boolean;
  readonly authHintCache?: SaveAuthHintCache;
  readonly mutationNames?: readonly string[];
};

const NO_ACCESS_CONFIG_MUTATIONS: ReadonlySet<string> = new Set([
  'acknowledgeWriteRejection',
  'applyEnsuredUsername',
  'closeEndedOpenSessions',
  'closeStoppedOpenSessions',
  'completeGameLesson',
  'ensureDevice',
  'ensureProfile',
  'markSpaceJoinAnnounced',
  'noteGameSessionSeats',
  'resetGameLessonProgress',
]);

const ACCESS_QUERIES: ReadonlySet<string> = new Set([
  'billingSummary',
  'chessMultiplayerSpace',
  'friendActivity',
  'matchActivity',
  'matchKeptActivity',
  'matchKeptRecord',
  'matchRecord',
  'mySubscription',
  'recommendedFriends',
  'userAchievements',
  'userActivityFeed',
  'userFriendsList',
  'userProfileView',
]);

const AUTH_HINT_TTL_MS = 5 * 60_000;
const AUTH_HINT_MAX = 256;

type AuthHintEntry = {
  readonly auth: SyncAppAuth;
  readonly expiresAt: number;
};

export type SaveAuthHintCache = {
  read(request: Request): SyncAppAuth | undefined;
  remember(request: Request, auth: SyncAppAuth | AuthErrorBody): void;
  invalidateAccount(accountId: string): void;
  invalidateBearer(token: string): void;
};

function hashBearerToken(token: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x84222325;
  for (let i = 0; i < token.length; i += 1) {
    const code = token.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 0x01000193);
    h2 = Math.imul(h2 ^ (code + i), 0x01000193);
  }
  return `${token.length}:${(h1 >>> 0).toString(36)}:${(h2 >>> 0).toString(36)}`;
}

function bearerTokenOf(request: Request): string | null {
  const header = request.headers.get('Authorization');
  if (header === null || !header.startsWith('Bearer ')) return null;
  const token = header.slice('Bearer '.length).trim();
  return token.length > 0 ? token : null;
}

function authHintKey(request: Request): string | undefined {
  const deviceId = request.headers.get(ANON_ID_HEADER)?.trim();
  if (!isUuid(deviceId)) return undefined;
  const bearer = bearerTokenOf(request);
  return bearer === null
    ? `anon:${deviceId}`
    : `bearer:${deviceId}:${hashBearerToken(bearer)}`;
}

export function createSaveAuthHintCache(now: () => number): SaveAuthHintCache {
  const entries = new Map<string, AuthHintEntry>();
  return {
    read(request) {
      const key = authHintKey(request);
      if (key === undefined) return undefined;
      const entry = entries.get(key);
      if (entry === undefined) return undefined;
      if (entry.expiresAt <= now()) {
        entries.delete(key);
        return undefined;
      }
      return entry.auth;
    },
    remember(request, auth) {
      const key = authHintKey(request);
      if (key === undefined) return;
      if (isAuthErrorBody(auth)) {
        entries.delete(key);
        return;
      }
      if (entries.size >= AUTH_HINT_MAX && !entries.has(key)) {
        const oldest = entries.keys().next().value;
        if (oldest !== undefined) entries.delete(oldest);
      }
      entries.set(key, {
        auth,
        expiresAt: now() + AUTH_HINT_TTL_MS,
      });
    },
    invalidateAccount(accountId) {
      if (accountId.length === 0) return;
      for (const [key, entry] of entries) {
        if (
          entry.auth.accountId === accountId ||
          entry.auth.actorId === accountId
        ) {
          entries.delete(key);
        }
      }
    },
    invalidateBearer(token) {
      const trimmed = token.trim();
      if (trimmed.length === 0) return;
      const suffix = `:${hashBearerToken(trimmed)}`;
      for (const key of entries.keys()) {
        if (key.startsWith('bearer:') && key.endsWith(suffix)) {
          entries.delete(key);
        }
      }
    },
  };
}

function isMutationsSaveRequest(request: Request): boolean {
  if (request.method !== 'POST') return false;
  try {
    return new URL(request.url).pathname.endsWith('/mutations');
  } catch {
    return false;
  }
}

function isQueryRequest(request: Request): boolean {
  if (request.method !== 'POST') return false;
  try {
    return new URL(request.url).pathname.endsWith('/query');
  } catch {
    return false;
  }
}

function hasBearerToken(request: Request): boolean {
  return bearerTokenOf(request) !== null;
}

function batchNeedsAccessConfig(
  mutationNames: readonly string[] | undefined
): boolean {
  if (mutationNames === undefined || mutationNames.length === 0) return true;
  return mutationNames.some((name) => !NO_ACCESS_CONFIG_MUTATIONS.has(name));
}

function requestNeedsAccess(
  request: Request,
  db: SqlClient | undefined,
  mutationNames: readonly string[] | undefined
): boolean {
  if (isMutationsSaveRequest(request))
    return batchNeedsAccessConfig(mutationNames);
  const queries =
    db === undefined || !isQueryRequest(request)
      ? undefined
      : requestReadSharing.getBatchQueryNames(db);
  return queries === undefined || !queries.isDisjointFrom(ACCESS_QUERIES);
}

type DirectPrefetch<T = readonly Record<string, unknown>[]> = {
  readonly id: string;
  readonly read: Promise<T>;
};

function startHintedAccountPrivacyPrefetch(
  db: SqlClient,
  actorId: string
): DirectPrefetch {
  const read = db.query(sql<Record<string, unknown>>`
    SELECT deletion_at
    FROM profile_account_privacy
    WHERE owner_id = ${actorId}
    LIMIT 1
  `);
  void read.catch(() => undefined);
  return { id: actorId, read };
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
  options: ResolveSaveAuthOptions | undefined,
  authHint: SyncAppAuth | undefined
): {
  readonly hinted?: DirectPrefetch;
  readonly guest?: Promise<readonly Record<string, unknown>[]>;
} {
  if (
    options?.prefetchAccountPrivacy !== true ||
    db === undefined ||
    !isMutationsSaveRequest(request)
  ) {
    return {};
  }
  if (authHint !== undefined) {
    return { hinted: startHintedAccountPrivacyPrefetch(db, authHint.actorId) };
  }
  if (hasBearerToken(request)) {
    enableLinkedAccountPrivacyPrefetch(db);
    return {};
  }
  const guest = startGuestAccountPrivacyPrefetch(db, request);
  return guest === undefined ? {} : { guest };
}

function prepareSubscriptionPrefetch(
  request: Request,
  db: SqlClient | undefined,
  needsConfig: boolean,
  authHint: SyncAppAuth | undefined
): DirectPrefetch | undefined {
  if (
    db === undefined ||
    (!isMutationsSaveRequest(request) && !isQueryRequest(request)) ||
    !hasBearerToken(request)
  ) {
    return undefined;
  }
  if (!needsConfig) {
    skipLinkedSubscriptionPrefetch(db);
    return undefined;
  }
  if (authHint !== undefined) {
    const prefetched = prefetchSignInAccess(db, authHint);
    if (prefetched !== undefined) {
      skipLinkedSubscriptionPrefetch(db);
      rememberSignedInAccountSubscriptions(db, authHint, prefetched.read);
      return prefetched;
    }
  }
  return undefined;
}

function matchingPrefetch(
  prefetch: DirectPrefetch | undefined,
  actualId: string | null
): Promise<readonly Record<string, unknown>[]> | undefined {
  return prefetch !== undefined && prefetch.id === actualId
    ? prefetch.read
    : undefined;
}

type SaveAuthPrefetches = {
  readonly privacy: ReturnType<typeof prepareAccountPrivacyPrefetch>;
  readonly hintedSubscriptions: DirectPrefetch | undefined;
};

function rememberResolvedPrefetches(
  db: SqlClient | undefined,
  auth: SyncAppAuth | AuthErrorBody,
  prefetches: SaveAuthPrefetches
): void {
  if (db === undefined) return;
  const linkedPrivacy = takeLinkedAccountPrivacyRead(db);
  const linkedSubscriptions = takeLinkedSubscriptionRead(db);
  if (isAuthErrorBody(auth)) return;
  const subscriptions =
    matchingPrefetch(prefetches.hintedSubscriptions, auth.accountId) ??
    linkedSubscriptions;
  if (subscriptions !== undefined) {
    rememberSignedInAccountSubscriptions(db, auth, subscriptions);
  }
  const matchedPrivacy = matchingPrefetch(
    prefetches.privacy.hinted,
    auth.actorId
  );
  rememberPrefetchedAccountPrivacy(db, auth, {
    linked: matchedPrivacy ?? linkedPrivacy,
    guest: matchedPrivacy ?? prefetches.privacy.guest,
  });
}

function prepareBillingExternalAccountsPrefetch(
  request: Request,
  db: SqlClient | undefined,
  authHint: SyncAppAuth | undefined
): void {
  if (
    db === undefined ||
    authHint === undefined ||
    !hasBearerToken(request) ||
    !isQueryRequest(request)
  ) {
    return;
  }
  const batchNames = requestReadSharing.getBatchQueryNames(db);
  if (
    batchNames === undefined ||
    !batchNames.has('billingSummary') ||
    batchNames.has('ownExternalAccounts')
  ) {
    return;
  }
  void prefetchOwnExternalAccounts(db, authHint.actorId)?.catch(
    () => undefined
  );
}

export async function resolveSaveAuth(
  request: Request,
  db?: SqlClient,
  options?: ResolveSaveAuthOptions
): Promise<SyncAppAuth | AuthErrorBody> {
  const authHint = options?.authHintCache?.read(request);
  const needsConfig = requestNeedsAccess(request, db, options?.mutationNames);
  const config =
    db === undefined || !needsConfig ? undefined : readAccessConfig(db);
  void config?.catch(() => undefined);
  prepareBillingExternalAccountsPrefetch(request, db, authHint);
  const privacy = prepareAccountPrivacyPrefetch(request, db, options, authHint);
  const hintedSubscriptions = prepareSubscriptionPrefetch(
    request,
    db,
    needsConfig,
    authHint
  );
  const authP = resolveSessionReplayAuth(request, db);
  const prefetches: SaveAuthPrefetches = {
    privacy,
    hintedSubscriptions,
  };
  const auth = await authP;
  if (config !== undefined) await config;
  rememberResolvedPrefetches(db, auth, prefetches);
  options?.authHintCache?.remember(request, auth);
  return auth;
}
