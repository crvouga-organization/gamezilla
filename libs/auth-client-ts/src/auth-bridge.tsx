import {
  LAST_LOCAL_ACCOUNT_ID_KEY,
  SESSION_EXPIRES_AT_KEY,
  SESSION_TOKEN_KEY,
} from '@libs/auth-shared-ts/auth-storage-keys';
import {
  shouldClearAccountOnExternalUserChange,
  shouldClearCapabilityOnBaSignedOut,
} from '@libs/auth-shared-ts/resolve-client-identity';
import { SessionCapabilityStore } from '@libs/auth-shared-ts/session-capability';
import {
  authSessionError,
  isAuthSessionSignedIn,
} from '@libs/auth-shared-ts/session-snapshot';
import type { AuthClientPort } from '@pkgs/auth-root-shared-ts/auth-client-port';
import type { AuthSessionState } from '@pkgs/auth-root-shared-ts/auth-session-state';
import { useClock, useTimers } from '@pkgs/clock-client-ts/solid';
import { useAppLifecycle } from '@pkgs/device-client-ts/solid';
import { onAppResume } from '@pkgs/device-shared-ts/web-app-lifecycle';
import {
  useHttpClient,
  useOptionalOriginAvailability,
} from '@pkgs/http-client-client-ts/solid';
import { useLogger } from '@pkgs/logger-client-ts/solid';
import {
  createSecureStorageItem,
  type SecureStorageItem,
  useSecureStorageStore,
} from '@pkgs/secure-storage-root-client-ts/solid';
import type { SecureStorageStore } from '@pkgs/secure-storage-root-shared-ts/secure-storage-store';
import { writeSecureStorageItem } from '@pkgs/secure-storage-root-shared-ts/secure-storage-store';
import { createSubscriptionSignal } from '@pkgs/solid-context-client-ts/subscription-signal';
import { useCreateId } from '@pkgs/uuid-client-ts/solid';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createEffect,
  createMemo,
  type ParentProps,
} from 'solid-js';
import type { AuthBridgeRefreshDeps } from './auth-bridge-refresh';
import { AuthBridgeRefresh } from './auth-bridge-refresh';
import { useAuthClientPort } from './auth-client-provider';
import { useConfigService } from './config-service-context';
import { SessionBearerTokenResolver } from './resolve-session-bearer-token';
import {
  type AuthRevocationSubscriber,
  useAuthRevocationChannel,
  useRevalidateSession,
  useRevalidateSessionWhenOriginReturns,
} from './session-invalidation';
import { SignOutIntentContext, signOutIntentOf } from './sign-out-intent';
import { useDeviceId } from './use-device-id';
import { useFreshAuthToken } from './use-fresh-auth-token';

export {
  type AuthRevocationSubscriber,
  notifyAuthHttpStatus,
  SESSION_REVALIDATE_MS,
  type SessionRevalidationReason,
  type SessionRevalidationTrigger,
  subscribeAuthRevocationChannel,
  triggerImmediateSessionRevalidation,
  useAuthRevocationChannel,
} from './session-invalidation';

function normalizeExpiresAt(raw: unknown): string | null {
  if (raw instanceof Date) return raw.toISOString();
  if (typeof raw === 'string' && raw.length > 0) return raw;
  return null;
}

function useClearStaleAccountOnExternalUserChange(args: {
  authState: Accessor<AuthSessionState>;
  deps: Accessor<AuthBridgeRefreshDeps>;
}): void {
  const previousExternalUserIdRef: { current: string | null } = {
    current: null,
  };

  createEffect(
    () => ({ authState: args.authState(), deps: args.deps() }),
    ({ authState, deps }) => {
      const isSignedIn = isAuthSessionSignedIn(authState);
      const externalUserId = authState.session?.externalUserId ?? null;
      if (!authState.isHydrated) return;
      if (!isSignedIn || externalUserId === null) {
        if (!isSignedIn) previousExternalUserIdRef.current = null;
        return;
      }
      const stored = new SessionCapabilityStore(
        deps.store
      ).readExternalUserId();
      const previous = previousExternalUserIdRef.current ?? stored;
      previousExternalUserIdRef.current = externalUserId;
      if (
        !shouldClearAccountOnExternalUserChange(
          previous,
          externalUserId,
          isSignedIn
        )
      ) {
        return;
      }
      deps.lastSyncedTokenRef.current = null;
      if (deps.lastSyncedAtRef !== undefined) {
        deps.lastSyncedAtRef.current = null;
      }
      void writeSecureStorageItem(deps.store, LAST_LOCAL_ACCOUNT_ID_KEY, null);
    }
  );
}

async function handleBaSignedIn(args: {
  deps: AuthBridgeRefreshDeps;
  port: AuthClientPort;
  expiresAt: string | null;
  externalUserId: string | null;
}): Promise<void> {
  const { deps, port, expiresAt, externalUserId } = args;
  const token = await new SessionBearerTokenResolver(deps.timers).resolve(port);
  if (token === null) {
    deps.log.warn('signed in but bearer token unavailable');
    return;
  }
  if (deps.lastSyncedTokenRef.current === token) return;
  await new AuthBridgeRefresh(deps).runRefresh({
    token,
    expiresAt,
    externalUserId,
    force: false,
  });
}

function useStorageFirstBoot(args: {
  deps: Accessor<AuthBridgeRefreshDeps>;
  tokenHydrated: Accessor<boolean>;
  accountIdHydrated: Accessor<boolean>;
}): void {
  const bootedRef = { current: false };

  createEffect(
    () => ({
      hydrated: args.tokenHydrated() && args.accountIdHydrated(),
      deps: args.deps(),
    }),
    ({ hydrated, deps }) => {
      if (!hydrated || bootedRef.current) return;
      const session = new SessionCapabilityStore(deps.store);
      const token = session.readToken();
      bootedRef.current = true;
      if (token === null) {
        void new AuthBridgeRefresh(deps).bindLocalAccountThenEnsure();
        return;
      }
      const expiresAt = session.readExpiresAt();
      const externalUserId = session.readExternalUserId();
      deps.lastSyncedTokenRef.current = null;
      void new AuthBridgeRefresh(deps).runRefresh({
        token,
        expiresAt,
        externalUserId,
        force: true,
      });
    }
  );
}

async function reconcileAuthSession(args: {
  signedIn: boolean;
  expiresAt: string | null;
  externalUserId: string | null;
  sessionError: Error | null;
  deps: AuthBridgeRefreshDeps;
  port: AuthClientPort;
  wasBaSignedInRef: { current: boolean };
}): Promise<void> {
  const { deps, wasBaSignedInRef } = args;
  if (args.sessionError !== null) {
    deps.log.warn('auth session error', { error: args.sessionError.message });
  }
  if (!args.signedIn) {
    const storedToken = new SessionCapabilityStore(deps.store).readToken();
    const rotateAccount =
      storedToken !== null ||
      (wasBaSignedInRef.current && !deps.signOutIntentRef.current);
    const clear = shouldClearCapabilityOnBaSignedOut({
      storedToken,
      wasBaSignedIn: wasBaSignedInRef.current,
    });
    wasBaSignedInRef.current = false;
    if (clear) {
      await new AuthBridgeRefresh(deps).handleSignedOut({
        rotateAccount,
        endedElsewhere: storedToken !== null,
      });
    }
    return;
  }
  if (!wasBaSignedInRef.current) {
    deps.lastSyncedTokenRef.current = null;
    wasBaSignedInRef.current = true;
  }
  await handleBaSignedIn({
    deps,
    port: args.port,
    expiresAt: args.expiresAt,
    externalUserId: args.externalUserId,
  });
}

function useReconcileAuthSession(args: {
  authState: Accessor<AuthSessionState>;
  port: AuthClientPort;
  deps: Accessor<AuthBridgeRefreshDeps>;
}): void {
  const wasBaSignedInRef = { current: false };
  const chainRef = { current: Promise.resolve() };

  createEffect(
    () => ({ authState: args.authState(), deps: args.deps() }),
    ({ authState, deps }) => {
      if (!authState.isHydrated) return;
      const next = {
        signedIn: isAuthSessionSignedIn(authState),
        expiresAt: normalizeExpiresAt(authState.session?.expiresAt ?? null),
        externalUserId: authState.session?.externalUserId ?? null,
        sessionError: authSessionError(authState),
      };
      chainRef.current = chainRef.current
        .catch(() => undefined)
        .then(() =>
          reconcileAuthSession({
            ...next,
            deps,
            port: args.port,
            wasBaSignedInRef,
          })
        );
    }
  );
}

export const FOREGROUND_REFRESH_THROTTLE_MS = 15 * 60 * 1000;

const TOKEN_EXPIRY_BUFFER_MS = 60_000;

function isTokenExpiredOrNearExpiry(
  expiresAt: string | null,
  nowMs: number
): boolean {
  if (expiresAt === null) return false;
  const parsed = Date.parse(expiresAt);
  if (!Number.isFinite(parsed)) return false;
  return parsed - nowMs <= TOKEN_EXPIRY_BUFFER_MS;
}

function shouldSkipForegroundRefresh(args: {
  readonly deps: AuthBridgeRefreshDeps;
  readonly expiresAt: string | null;
}): boolean {
  if (args.deps.now === undefined) return false;
  const nowMs = args.deps.now();
  const lastSyncedAt = args.deps.lastSyncedAtRef?.current ?? null;
  const recentlyRefreshed =
    args.deps.lastSyncedTokenRef.current !== null &&
    lastSyncedAt !== null &&
    nowMs >= lastSyncedAt &&
    nowMs - lastSyncedAt < FOREGROUND_REFRESH_THROTTLE_MS;
  return (
    recentlyRefreshed && !isTokenExpiredOrNearExpiry(args.expiresAt, nowMs)
  );
}

function useRefreshOnAppForeground(args: {
  enabled: Accessor<boolean>;
  port: AuthClientPort;
  expiresAt: Accessor<string | null>;
  externalUserId: Accessor<string | null>;
  deps: Accessor<AuthBridgeRefreshDeps>;
}): void {
  const lifecycle = useAppLifecycle();
  createEffect(
    () => args.enabled(),
    (enabled) => {
      if (!enabled) return;
      return onAppResume(lifecycle, () => {
        void (async () => {
          const deps = args.deps();
          const expiresAt = args.expiresAt();
          if (shouldSkipForegroundRefresh({ deps, expiresAt })) return;
          const token = await new SessionBearerTokenResolver(
            deps.timers
          ).resolve(args.port);
          if (token === null) return;
          await new AuthBridgeRefresh(deps).runRefresh({
            token,
            expiresAt,
            externalUserId: args.externalUserId(),
            force: true,
          });
        })();
      });
    }
  );
}

type CountUnshared = (accountId: string) => Promise<number | null>;

type RevocationChannelProp =
  | AuthRevocationSubscriber
  | Accessor<AuthRevocationSubscriber | null | undefined>;

type BridgeRefs = Pick<
  AuthBridgeRefreshDeps,
  | 'lastSyncedTokenRef'
  | 'inFlightRef'
  | 'pendingTokenRef'
  | 'signingInTokenRef'
  | 'signOutIntentRef'
> & {
  lastSyncedAtRef: { current: number | null };
};

function createBridgeRefs(): BridgeRefs {
  return {
    lastSyncedTokenRef: { current: null },
    lastSyncedAtRef: { current: null },
    inFlightRef: { current: false },
    pendingTokenRef: { current: null },
    signingInTokenRef: { current: null },
    signOutIntentRef: { current: false },
  };
}

function useBridgeEnvironment() {
  return {
    apiUrl: useConfigService().getApiUrl(),
    port: useAuthClientPort(),
    store: useSecureStorageStore(),
    deviceId: useDeviceId(),
    fetchFn: useHttpClient().fetch,
    originAvailability: useOptionalOriginAvailability(),
    authToken: useFreshAuthToken(),
    tokenItem: createSecureStorageItem(SESSION_TOKEN_KEY),
    accountItem: createSecureStorageItem(LAST_LOCAL_ACCOUNT_ID_KEY),
    expiresItem: createSecureStorageItem(SESSION_EXPIRES_AT_KEY),
    log: useLogger('auth-bridge'),
    clock: useClock(),
    timers: useTimers(),
    createId: useCreateId(),
  };
}

type BridgeEnvironment = ReturnType<typeof useBridgeEnvironment>;

function useSessionFacts(args: {
  authState: Accessor<AuthSessionState>;
  store: SecureStorageStore;
  expiresItem: SecureStorageItem;
}): {
  readonly expiresAt: Accessor<string | null>;
  readonly externalUserId: Accessor<string | null>;
} {
  const expiresAt = createMemo(
    () =>
      normalizeExpiresAt(args.authState().session?.expiresAt ?? null) ??
      (typeof args.expiresItem.value() === 'string'
        ? args.expiresItem.value()
        : null)
  );
  const externalUserId = createMemo(
    () =>
      args.authState().session?.externalUserId ??
      new SessionCapabilityStore(args.store).readExternalUserId()
  );
  return { expiresAt, externalUserId };
}

function createBridgeDeps(args: {
  env: BridgeEnvironment;
  refs: BridgeRefs;
  props: { readonly countUnshared?: CountUnshared | undefined };
}): Accessor<AuthBridgeRefreshDeps> {
  const { env, refs, props } = args;
  const origin = env.originAvailability;
  return createMemo<AuthBridgeRefreshDeps>(() => ({
    apiUrl: env.apiUrl,
    deviceId: env.deviceId(),
    fetchFn: env.fetchFn,
    store: env.store,
    log: env.log,
    now: env.clock.now,
    timers: env.timers,
    createId: env.createId,
    ...refs,
    countUnshared: props.countUnshared,
    ...(origin?.kind === 'health'
      ? {
          waitUntilAvailable: (signal?: AbortSignal | null) =>
            origin.waitUntilAvailable(signal),
        }
      : {}),
  }));
}

function useBridgeLifecycles(args: {
  env: BridgeEnvironment;
  refs: BridgeRefs;
  authState: Accessor<AuthSessionState>;
  deps: Accessor<AuthBridgeRefreshDeps>;
  expiresAt: Accessor<string | null>;
  externalUserId: Accessor<string | null>;
  revocationChannel?: Accessor<AuthRevocationSubscriber | null | undefined>;
}): void {
  const { env, refs, authState, deps } = args;
  useStorageFirstBoot({
    deps,
    tokenHydrated: env.tokenItem.isHydrated,
    accountIdHydrated: env.accountItem.isHydrated,
  });
  useClearStaleAccountOnExternalUserChange({ authState, deps });
  useReconcileAuthSession({ authState, port: env.port, deps });
  const refreshEnabled = createMemo(() => env.authToken() !== null);
  const accountId = createMemo(() => {
    const stored = env.accountItem.value();
    if (typeof stored === 'string' && stored.length > 0) return stored;
    return authState().session?.accountId ?? null;
  });
  useRefreshOnAppForeground({
    enabled: refreshEnabled,
    port: env.port,
    expiresAt: args.expiresAt,
    externalUserId: args.externalUserId,
    deps,
  });
  useRevalidateSession({
    enabled: refreshEnabled,
    port: env.port,
    origin: env.originAvailability,
    accountId,
    onImmediateInvalidation: () => {
      refs.lastSyncedAtRef.current = null;
    },
  });
  useRevalidateSessionWhenOriginReturns({
    enabled: refreshEnabled,
    port: env.port,
    origin: env.originAvailability,
  });
  if (args.revocationChannel !== undefined) {
    useAuthRevocationChannel({
      pubsub: args.revocationChannel,
      accountId: () => (refreshEnabled() ? accountId() : null),
    });
  }
}

/**
 * Reconciles local session capability (`sessionToken` + meta) with identity
 * refresh. IdP `useSession` is a ceremony/reconcile trigger only —
 * chrome reads secure storage.
 */
export function AuthBridge(
  props: ParentProps<{
    /** See {@link AuthBridgeRefreshDeps.countUnshared}. */
    readonly countUnshared?: CountUnshared;
    readonly revocationChannel?: RevocationChannelProp | undefined;
  }>
): JSX.Element {
  const env = useBridgeEnvironment();
  const authState = createSubscriptionSignal(env.port.session);
  const refs = createBridgeRefs();
  const { expiresAt, externalUserId } = useSessionFacts({
    authState,
    store: env.store,
    expiresItem: env.expiresItem,
  });
  const deps = createBridgeDeps({ env, refs, props });
  const revocationChannel = () =>
    typeof props.revocationChannel === 'function'
      ? props.revocationChannel()
      : props.revocationChannel;
  useBridgeLifecycles({
    env,
    refs,
    authState,
    deps,
    expiresAt,
    externalUserId,
    revocationChannel,
  });

  return (
    <SignOutIntentContext value={signOutIntentOf(deps)}>
      {props.children}
    </SignOutIntentContext>
  );
}
