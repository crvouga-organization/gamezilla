import { createSteadyEffect } from '@platform/clock-client/steady';
import { useAppLifecycle } from '@platform/device-client/solid';
import type { useOptionalOriginAvailability } from '@platform/http-context-client/solid';
import type { AuthClientPort } from '@platform/sign-in-shared/auth-client-port';
import {
  AUTH_REVOCATION_TOPIC,
  type AuthRevocationEvent,
  isAuthRevocationEvent,
} from '@product/auth-shared/account-privacy';
import type { Accessor } from 'solid-js';

type SessionRevalidationReason =
  | 'revocation_push'
  | 'auth_error_401'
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

function subscribeSessionInvalidation(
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

function subscribeAuthRevocationChannel(args: {
  readonly pubsub: AuthRevocationSubscriber;
  readonly accountId: string;
  readonly onRevoked?: ((event: AuthRevocationEvent) => void) | undefined;
}): () => void {
  const { pubsub, accountId } = args;
  return pubsub.subscribe(AUTH_REVOCATION_TOPIC(accountId), (data) => {
    if (!isAuthRevocationEvent(data) || data.accountId !== accountId) return;
    args.onRevoked?.(data);
    triggerImmediateSessionRevalidation({
      reason: 'revocation_push',
      accountId: data.accountId,
    });
  });
}

export function useAuthRevocationChannel(args: {
  readonly pubsub: Accessor<AuthRevocationSubscriber | null | undefined>;
  readonly accountId: Accessor<string | null | undefined>;
  readonly onRevoked?: ((event: AuthRevocationEvent) => void) | undefined;
}): void {
  createSteadyEffect(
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
      });
    }
  );
}

async function readSessionWhenReachable(args: {
  readonly port: AuthClientPort;
  readonly origin: ReturnType<typeof useOptionalOriginAvailability>;
  readonly mustRead: () => Promise<boolean>;
  readonly signal: AbortSignal;
}): Promise<void> {
  const { port, origin, signal } = args;
  if (!(await args.mustRead())) return;
  try {
    await origin?.waitUntilAvailable(signal);
  } catch {
    return;
  }
  if (signal.aborted || port.session.getSnapshot().isHydrated) return;
  await port.session.refresh().catch(() => undefined);
}

function createRefreshCoalescer(port: AuthClientPort) {
  let inFlight = false;
  let queued = false;
  let disposed = false;

  const drain = async (): Promise<void> => {
    inFlight = true;
    try {
      for (let pass = 0; pass < MAX_COALESCED_PASSES && !disposed; pass++) {
        queued = false;
        await Promise.resolve(port.session.refresh()).catch(() => undefined);
        if (!queued) break;
      }
    } finally {
      inFlight = false;
    }
  };

  const trigger = (): void => {
    if (disposed) return;
    if (inFlight) {
      queued = true;
      return;
    }
    void drain();
  };

  return {
    trigger,
    dispose: () => {
      disposed = true;
      queued = false;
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

function bindRevalidationListeners(args: {
  readonly lifecycle: ReturnType<typeof useAppLifecycle>;
  readonly coalescer: ReturnType<typeof createRefreshCoalescer>;
  readonly accountId: Accessor<string | null> | undefined;
  readonly onImmediateInvalidation: (() => void) | undefined;
}): () => void {
  const { lifecycle, coalescer } = args;
  let isOwed = false;
  const unsubLifecycle = lifecycle.subscribe((event) => {
    if (event !== 'online' && event !== 'foreground') return;
    if (!isOwed || !lifecycle.isOnline() || !lifecycle.isForeground()) return;
    isOwed = false;
    coalescer.trigger();
  });
  const unsubInvalidation = subscribeSessionInvalidation((trigger) => {
    if (!matchesAccount(trigger, args.accountId)) return;
    args.onImmediateInvalidation?.();
    isOwed = !lifecycle.isOnline();
    if (!isOwed) coalescer.trigger();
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
  readonly mustReadAtBoot: () => Promise<boolean>;
  readonly accountId?: Accessor<string | null>;
  readonly onImmediateInvalidation?: () => void;
}): void {
  const lifecycle = useAppLifecycle();
  createSteadyEffect(
    () => args.enabled(),
    (enabled) => {
      if (!enabled) return;
      const boot = new AbortController();
      if (!args.port.session.getSnapshot().isHydrated) {
        void readSessionWhenReachable({
          port: args.port,
          origin: args.origin,
          mustRead: args.mustReadAtBoot,
          signal: boot.signal,
        });
      }
      const coalescer = createRefreshCoalescer(args.port);
      const unbind = bindRevalidationListeners({
        lifecycle,
        coalescer,
        accountId: args.accountId,
        onImmediateInvalidation: args.onImmediateInvalidation,
      });
      return () => {
        boot.abort();
        coalescer.dispose();
        unbind();
      };
    }
  );
}
