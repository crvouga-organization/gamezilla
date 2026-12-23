import {
  AUTH_REVOCATION_TOPIC,
  type AuthRevocationEvent,
  isAuthRevocationEvent,
} from '@libs/auth-shared-ts/account-privacy';
import type { AuthClientPort } from '@pkgs/auth-root-shared-ts/auth-client-port';
import { useTimers } from '@pkgs/clock-client-ts/solid';
import { useAppLifecycle } from '@pkgs/device-client-ts/solid';
import type { useOptionalOriginAvailability } from '@pkgs/http-client-client-ts/solid';
import type { SyncEngineStatus } from '@pkgs/sync-engine-client-ts/sync-status';
import { type Accessor, createEffect } from 'solid-js';
import { originRevalidate } from './session-revalidate-on-origin';

export const SESSION_REVALIDATE_MS = 60 * 60 * 1000;

export type SessionRevalidationReason =
  | 'revocation_push'
  | 'auth_error_401'
  | 'offline_recovery'
  | 'push_reconnect'
  | 'manual';

export type SessionRevalidationTrigger = {
  readonly reason: SessionRevalidationReason;
  readonly accountId?: string | undefined;
};

export type AuthRevocationSubscriber = {
  readonly subscribe: (
    topic: string,
    handler: (data: unknown) => void
  ) => () => void;
  readonly onStatus?: (
    cb: (status: 'connected' | 'connecting' | 'down') => void
  ) => () => void;
  readonly status?: () => 'connected' | 'connecting' | 'down';
};

export type PushReconnectState = {
  readonly hadConnected: boolean;
  readonly sawDrop: boolean;
};

type SessionInvalidationListener = (
  trigger: SessionRevalidationTrigger
) => void;

const MAX_INVALIDATION_LISTENERS = 64;
const MAX_COALESCED_PASSES = 16;

function createBoundedInvalidationBus(maxListeners: number) {
  const listeners = new Set<SessionInvalidationListener>();
  return {
    subscribe(listener: SessionInvalidationListener): () => void {
      if (listeners.has(listener)) {
        listeners.delete(listener);
      } else if (listeners.size >= maxListeners) {
        const oldest = listeners.values().next().value;
        if (oldest !== undefined) listeners.delete(oldest);
      }
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    emit(trigger: SessionRevalidationTrigger): void {
      for (const listener of [...listeners]) listener(trigger);
    },
  };
}

const invalidationBus = createBoundedInvalidationBus(
  MAX_INVALIDATION_LISTENERS
);

export function subscribeSessionInvalidation(
  listener: SessionInvalidationListener
): () => void {
  return invalidationBus.subscribe(listener);
}

export function triggerImmediateSessionRevalidation(
  trigger: SessionRevalidationTrigger = { reason: 'manual' }
): void {
  invalidationBus.emit(trigger);
}

export function notifyAuthHttpStatus(
  status: number,
  accountId?: string
): boolean {
  if (status !== 401) return false;
  triggerImmediateSessionRevalidation({
    reason: 'auth_error_401',
    ...(accountId === undefined ? {} : { accountId }),
  });
  return true;
}

export function initialPushReconnectState(
  status: SyncEngineStatus
): PushReconnectState {
  const connected =
    status.online &&
    (status.connection === 'connected' || status.connection === 'syncing');
  return {
    hadConnected: connected,
    sawDrop: !status.online,
  };
}

export function nextPushReconnectState(
  prev: PushReconnectState,
  status: SyncEngineStatus
): { readonly state: PushReconnectState; readonly revalidate: boolean } {
  if (!status.online) {
    return {
      state: { hadConnected: prev.hadConnected, sawDrop: true },
      revalidate: false,
    };
  }
  if (status.connection === 'disconnected' && prev.hadConnected) {
    return {
      state: { hadConnected: true, sawDrop: true },
      revalidate: false,
    };
  }
  const live =
    status.connection === 'connected' || status.connection === 'syncing';
  if (live) {
    return {
      state: { hadConnected: true, sawDrop: false },
      revalidate: prev.sawDrop,
    };
  }
  return { state: prev, revalidate: false };
}

export function subscribeAuthRevocationChannel(args: {
  readonly pubsub: AuthRevocationSubscriber;
  readonly accountId: string;
  readonly onRevoked?: ((event: AuthRevocationEvent) => void) | undefined;
  readonly onReconnect?: (() => void) | undefined;
}): () => void {
  const { pubsub, accountId } = args;
  const unsubTopic = pubsub.subscribe(
    AUTH_REVOCATION_TOPIC(accountId),
    (data) => {
      if (!isAuthRevocationEvent(data) || data.accountId !== accountId) return;
      args.onRevoked?.(data);
      triggerImmediateSessionRevalidation({
        reason: 'revocation_push',
        accountId: data.accountId,
      });
    }
  );
  let sawDown = pubsub.status?.() === 'down';
  const unsubStatus = pubsub.onStatus?.((status) => {
    if (status === 'down') {
      sawDown = true;
      return;
    }
    if (status === 'connected' && sawDown) {
      sawDown = false;
      args.onReconnect?.();
      triggerImmediateSessionRevalidation({
        reason: 'push_reconnect',
        accountId,
      });
    }
  });
  return () => {
    unsubTopic();
    unsubStatus?.();
  };
}

export function useAuthRevocationChannel(args: {
  readonly pubsub: Accessor<AuthRevocationSubscriber | null | undefined>;
  readonly accountId: Accessor<string | null | undefined>;
  readonly onRevoked?: ((event: AuthRevocationEvent) => void) | undefined;
  readonly onReconnect?: (() => void) | undefined;
}): void {
  createEffect(
    () => ({ pubsub: args.pubsub(), accountId: args.accountId() }),
    ({ pubsub, accountId }) => {
      if (
        pubsub === null ||
        pubsub === undefined ||
        accountId === null ||
        accountId === undefined ||
        accountId.length === 0
      ) {
        return;
      }
      return subscribeAuthRevocationChannel({
        pubsub,
        accountId,
        onRevoked: args.onRevoked,
        onReconnect: args.onReconnect,
      });
    }
  );
}

async function hydrateSessionWhenReachable(
  port: AuthClientPort,
  origin: ReturnType<typeof useOptionalOriginAvailability>,
  signal: AbortSignal
): Promise<void> {
  try {
    await origin?.waitUntilAvailable(signal);
  } catch {
    return;
  }
  if (signal.aborted || port.session.getSnapshot().isHydrated) return;
  await port.session.refresh().catch(() => undefined);
}

function createRefreshCoalescer(port: AuthClientPort) {
  const state = { inFlight: false, queued: false, disposed: false };
  const isQueued = (): boolean => state.queued;

  const drain = async (): Promise<void> => {
    state.inFlight = true;
    try {
      for (
        let pass = 0;
        pass < MAX_COALESCED_PASSES && !state.disposed;
        pass++
      ) {
        state.queued = false;
        await Promise.resolve(port.session.refresh()).catch(() => undefined);
        if (!isQueued()) break;
      }
    } finally {
      state.inFlight = false;
    }
  };

  const trigger = (): void => {
    if (state.disposed) return;
    if (state.inFlight) {
      state.queued = true;
      return;
    }
    void drain();
  };

  return {
    trigger,
    dispose: () => {
      state.disposed = true;
      state.queued = false;
    },
  };
}

function matchesAccount(
  trigger: SessionRevalidationTrigger,
  accountId: Accessor<string | null> | undefined
): boolean {
  if (trigger.accountId === undefined || accountId === undefined) return true;
  const current = accountId();
  return current === null || current === trigger.accountId;
}

function createIntervalController(
  timers: ReturnType<typeof useTimers>,
  lifecycle: ReturnType<typeof useAppLifecycle>,
  onTick: () => void
) {
  let intervalId: unknown;
  const start = (): void => {
    if (
      intervalId !== undefined ||
      !lifecycle.isForeground() ||
      !lifecycle.isOnline()
    ) {
      return;
    }
    intervalId = timers.setInterval(() => {
      if (lifecycle.isForeground() && lifecycle.isOnline()) onTick();
    }, SESSION_REVALIDATE_MS);
  };
  const stop = (): void => {
    if (intervalId === undefined) return;
    timers.clearInterval(intervalId);
    intervalId = undefined;
  };
  return { start, stop };
}

function bindRevalidationListeners(args: {
  readonly lifecycle: ReturnType<typeof useAppLifecycle>;
  readonly interval: ReturnType<typeof createIntervalController>;
  readonly coalescer: ReturnType<typeof createRefreshCoalescer>;
  readonly accountId: Accessor<string | null> | undefined;
  readonly onImmediateInvalidation: (() => void) | undefined;
}): () => void {
  const { lifecycle, interval, coalescer } = args;
  const listenerState = {
    sawOffline: !lifecycle.isOnline(),
    pendingRevalidate: false,
  };
  const isPendingRevalidate = (): boolean => listenerState.pendingRevalidate;
  const unsubLifecycle = lifecycle.subscribe((event) => {
    if (event === 'background') {
      interval.stop();
    } else if (event === 'offline') {
      listenerState.sawOffline = true;
      interval.stop();
    } else if (event === 'online') {
      if (listenerState.sawOffline) {
        listenerState.sawOffline = false;
        if (lifecycle.isForeground()) coalescer.trigger();
        else listenerState.pendingRevalidate = true;
      }
      interval.start();
    } else {
      interval.start();
      if (isPendingRevalidate() && lifecycle.isOnline()) {
        listenerState.pendingRevalidate = false;
        coalescer.trigger();
      }
    }
  });
  const unsubInvalidation = subscribeSessionInvalidation((trigger) => {
    if (!matchesAccount(trigger, args.accountId)) return;
    args.onImmediateInvalidation?.();
    if (!lifecycle.isOnline()) {
      listenerState.pendingRevalidate = true;
      return;
    }
    listenerState.pendingRevalidate = false;
    coalescer.trigger();
  });
  return () => {
    unsubLifecycle();
    unsubInvalidation();
  };
}

export function useRevalidateSession(args: {
  readonly enabled: Accessor<boolean>;
  readonly port: AuthClientPort;
  readonly origin: ReturnType<typeof useOptionalOriginAvailability>;
  readonly accountId?: Accessor<string | null>;
  readonly onImmediateInvalidation?: () => void;
}): void {
  const timers = useTimers();
  const lifecycle = useAppLifecycle();
  createEffect(
    () => args.enabled(),
    (enabled) => {
      if (!enabled) return;
      const boot = new AbortController();
      if (!args.port.session.getSnapshot().isHydrated) {
        void hydrateSessionWhenReachable(args.port, args.origin, boot.signal);
      }
      const coalescer = createRefreshCoalescer(args.port);
      const interval = createIntervalController(timers, lifecycle, () =>
        coalescer.trigger()
      );
      interval.start();
      const unbind = bindRevalidationListeners({
        lifecycle,
        interval,
        coalescer,
        accountId: args.accountId,
        onImmediateInvalidation: args.onImmediateInvalidation,
      });
      return () => {
        boot.abort();
        coalescer.dispose();
        interval.stop();
        unbind();
      };
    }
  );
}

export function useRevalidateSessionWhenOriginReturns(args: {
  readonly enabled: Accessor<boolean>;
  readonly port: AuthClientPort;
  readonly origin: ReturnType<typeof useOptionalOriginAvailability>;
}): void {
  createEffect(
    () => args.enabled(),
    (enabled) => {
      const origin = args.origin;
      if (!enabled || origin?.kind !== 'health') {
        return;
      }
      let sawUnavailable = false;
      return origin.subscribe(() => {
        const next = originRevalidate({
          sawUnavailable,
          phase: origin.getSnapshot().phase,
        });
        sawUnavailable = next.sawUnavailable;
        if (!next.revalidate) return;
        void args.port.session.refresh();
      });
    }
  );
}
