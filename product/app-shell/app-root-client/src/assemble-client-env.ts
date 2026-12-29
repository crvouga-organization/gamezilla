import { deferredModule } from '@platform/async-shared/deferred';
import { createPolicedHaptics } from '@platform/device-shared/haptic-policy';
import type { OriginAvailability } from '@platform/http-client-shared/origin-availability';
import type { PubSub } from '@platform/pubsub-shared/interface';
import type { ClientEnv } from '@product/app-env-client/client-env';
import { createDirectMessages } from '@product/app-module-shared/direct-messages';
import { canSubscribeToTopic } from '@product/app-module-shared/sync';
import type { ModerationRules } from '@product/moderation-shared/moderation-rules';
import type { AppModeration } from '@product/moderation-shared/policy';
import { setOriginAvailability } from './origin-availability-for-env';

export type AssembleClientEnvArgs = Omit<
  ClientEnv,
  'events' | 'directMessages' | 'emailSignIn' | 'moderation'
> & {
  readonly events?: PubSub;
  readonly getEvents?: () => PubSub;
  readonly emailSignIn?: boolean;
  readonly isEmailSignIn?: () => boolean;
  readonly originAvailability: OriginAvailability;
  readonly moderation?: ClientEnv['moderation'];
};

function readEventsForEnv(args: AssembleClientEnvArgs): () => PubSub {
  return () => {
    if (args.getEvents !== undefined) return args.getEvents();
    if (args.events !== undefined) return args.events;
    throw new Error('assembleClientEnv: events or getEvents is required');
  };
}

function optionalEnvFields(
  args: AssembleClientEnvArgs
): Partial<
  Pick<
    ClientEnv,
    | 'reconcileIntervalMs'
    | 'resetLocalStorage'
    | 'geolocation'
    | 'push'
    | 'emailSignIn'
    | 'shareLink'
    | 'storeBilling'
    | 'windowFocus'
  >
> {
  return {
    ...(args.reconcileIntervalMs !== undefined && {
      reconcileIntervalMs: args.reconcileIntervalMs,
    }),
    ...(args.resetLocalStorage !== undefined && {
      resetLocalStorage: args.resetLocalStorage,
    }),
    ...(args.geolocation !== undefined && { geolocation: args.geolocation }),
    ...(args.push !== undefined && { push: args.push }),
    ...(args.isEmailSignIn === undefined &&
      args.emailSignIn !== undefined && { emailSignIn: args.emailSignIn }),
    ...(args.shareLink !== undefined && { shareLink: args.shareLink }),
    ...(args.storeBilling !== undefined && { storeBilling: args.storeBilling }),
    ...(args.windowFocus !== undefined && { windowFocus: args.windowFocus }),
  };
}

function attachEmailSignInGetter(
  env: ClientEnv,
  readEmailSignIn: (() => boolean) | undefined
): void {
  if (readEmailSignIn === undefined) return;
  Object.defineProperty(env, 'emailSignIn', {
    enumerable: true,
    configurable: true,
    get: () => readEmailSignIn(),
  });
}

const PASS_THROUGH_MODERATION: AppModeration = {
  fingerprint: 'deferred',
  inspect: () => [],
  checkWrite: () => ({ allowed: true }),
  display: (_kind, text) => ({ masked: false, text }),
  inspectDynamic: () => Promise.resolve([]),
};

const MODERATION_RULES = deferredModule(
  () => import('@product/moderation-shared/moderation-rules')
);

function createDeferredModerationRules(): ModerationRules {
  let loaded: ModerationRules | null = null;
  let pending: Promise<void> | null = null;
  const listeners = new Set<() => void>();
  const notify = (): void => {
    for (const listener of [...listeners]) listener();
  };
  const ready = (): Promise<void> => {
    if (loaded !== null) return Promise.resolve();
    pending ??= MODERATION_RULES.load()
      .then((mod) => {
        loaded = mod.shippedModerationRules();
        notify();
      })
      .catch((error: unknown) => {
        pending = null;
        throw error;
      });
    return pending;
  };
  return {
    current: Object.assign(() => loaded?.current() ?? PASS_THROUGH_MODERATION, {
      shipped: true,
    }),
    at: (atMs) => loaded?.at(atMs) ?? PASS_THROUGH_MODERATION,
    subscribe: (listener) => {
      listeners.add(listener);
      const stop = loaded?.subscribe(listener);
      return () => {
        listeners.delete(listener);
        stop?.();
      };
    },
    ready,
  };
}

export function assembleClientEnv(args: AssembleClientEnvArgs): ClientEnv {
  const readEvents = readEventsForEnv(args);
  const env: ClientEnv = {
    motion: args.motion,
    clock: args.clock,
    timers: args.timers,
    frame: args.frame,
    createId: args.createId,
    random: args.random,
    seed: args.seed,
    server: args.server,
    get events() {
      return readEvents();
    },
    directMessages: createDirectMessages(),
    createPubSub: args.createPubSub,
    canSubscribe: args.canSubscribe ?? canSubscribeToTopic,
    openSqlClient: args.openSqlClient,
    syncLease: args.syncLease,
    ...(args.sessionIdentity === undefined
      ? {}
      : { sessionIdentity: args.sessionIdentity }),
    kv: args.kv,
    secureStorage: args.secureStorage,
    room: args.room,
    network: args.network,
    lifecycle: args.lifecycle,
    clipboard: args.clipboard,
    haptics: createPolicedHaptics(args.haptics, args.clock),
    audio: args.audio,
    devMenu: args.devMenu,
    objectStore: args.objectStore,
    serverUrl: args.serverUrl,
    origin: args.origin,
    hardReload: args.hardReload,
    createAuthClient: args.createAuthClient,
    openExternalUrl: args.openExternalUrl,
    hostedBillingAvailable: args.hostedBillingAvailable ?? true,
    resolveDatabaseName: args.resolveDatabaseName,
    moderation: args.moderation ?? createDeferredModerationRules(),
    ...optionalEnvFields(args),
  };
  attachEmailSignInGetter(env, args.isEmailSignIn);
  setOriginAvailability(env, args.originAvailability);
  return env;
}
