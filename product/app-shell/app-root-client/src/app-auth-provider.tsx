import { createSteadyEffect } from '@platform/clock-client/steady';
import { hasPriorLocalDatabase } from './local-db-boot-marker';
import { reviewPendingMutations } from '@platform/sync-engine-client/cancel-unaccepted-mutation';
import { pendingMutationCount } from '@platform/sync-engine-snapshots-client/mutation-status';
import {
  useClientEnv,
  useSyncEnginePool,
} from '@product/app-env-client/client-env-context';
import type { AppSyncEngine } from '@product/app-env-client/create-local-sync-engine';
import { AuthBridge } from '@product/auth-client/auth-bridge';
import { AuthClientProvider } from '@product/auth-client/auth-client-provider';
import type { JSX } from '@solidjs/web';
import { untrack } from 'solid-js';
import {
  LocalIdentityProvider,
  type LocalIdentityValue,
  useLocalIdentity,
} from './identity-context';
import { useOpenSyncEngine } from './use-sync-engine-boot-views';

type ReviewedChanges = {
  readonly rows: ReadonlyMap<string, string>;
  readonly current: () => boolean;
};

async function discardChanges(
  engine: AppSyncEngine,
  owner: { accountId: string; clientId: string; isCurrent: () => boolean },
  signal?: AbortSignal,
  review?: ReviewedChanges
) {
  signal?.throwIfAborted();
  const isCurrent = () => owner.isCurrent() && (review?.current() ?? true);
  if (!isCurrent()) throw new Error('Sign-in changed');
  await engine.clearLocalData({
    reason: 'signed-out',
    owner: { ...owner, isCurrent, reviewed: review?.rows },
    signal,
  });
  const pending = await pendingMutationCount(engine.db, owner.clientId);
  signal?.throwIfAborted();
  if (!isCurrent()) throw new Error('Sign-in changed');
  if (pending !== 0) throw new Error('Unsent changes remain on this device');
}

export function signOutQueue(
  identity: LocalIdentityValue,
  ready: (accountId: string) => AppSyncEngine | null,
  open: (accountId: string) => Promise<AppSyncEngine>
) {
  const failedReopens = new WeakSet<AppSyncEngine>();
  async function withAccount<T>(
    accountId: string,
    work: (
      engine: AppSyncEngine,
      deviceId: string,
      current: () => boolean
    ) => Promise<T>
  ): Promise<T> {
    const deviceId = untrack(identity.deviceId);
    const token = untrack(identity.sessionToken);
    const current = () =>
      untrack(identity.userId) === accountId &&
      untrack(identity.sessionToken) === token &&
      untrack(identity.deviceId) === deviceId;
    if (!token || !deviceId || !current()) throw new Error('Sign-in changed');
    const existing = ready(accountId);
    const engine = existing ?? (await open(accountId));
    if (!existing && engine.temporaryStorage) failedReopens.add(engine);
    if (!current()) throw new Error('Sign-in changed');
    if (failedReopens.has(engine))
      throw new Error('Saved changes are unavailable');
    return work(engine, deviceId, current);
  }

  const discard =
    (review?: ReviewedChanges) => (accountId: string, signal?: AbortSignal) =>
      withAccount(accountId, (engine, clientId, isCurrent) =>
        discardChanges(
          engine,
          { accountId, clientId, isCurrent },
          signal,
          review
        )
      );

  return {
    countUnshared: (accountId: string) =>
      withAccount(accountId, async (engine) => {
        await engine.shareWaitingChanges?.();
        return engine.pendingMutationCount();
      }),
    reviewUnshared: (accountId: string) =>
      withAccount(accountId, async (engine, deviceId, current) => {
        const rows = await reviewPendingMutations(engine.db, deviceId);
        if (!current()) throw new Error('Sign-in changed');
        return discard({ rows, current });
      }),
    forgetUnshared: discard(),
  };
}

function AccountBridge(props: { readonly children: JSX.Element }): JSX.Element {
  const env = useClientEnv();
  const pool = useSyncEnginePool();
  const queue = signOutQueue(
    useLocalIdentity(),
    (userId) => pool.peekReady(env.resolveDatabaseName({ userId })),
    useOpenSyncEngine()
  );
  return (
    <AuthBridge
      countUnshared={queue.countUnshared}
      reviewUnshared={queue.reviewUnshared}
      forgetUnshared={queue.forgetUnshared}
      serverDemand={env.serverDemand}
      revocationChannel={env.directMessages}
    >
      {props.children}
    </AuthBridge>
  );
}

function OpenEarly(): JSX.Element {
  const identity = useLocalIdentity();
  const open = useOpenSyncEngine();
  createSteadyEffect(
    () => ({ user: identity.userId(), device: identity.deviceId() }),
    ({ user, device }) => {
      if (user !== null && device !== null && hasPriorLocalDatabase(user))
        void open(user).catch(() => undefined);
    }
  );
  return null;
}

export function AppAuthProvider(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const env = useClientEnv();
  return (
    <AuthClientProvider port={env.createAuthClient(env.server)}>
      <LocalIdentityProvider>
        <OpenEarly />
        <AccountBridge>{props.children}</AccountBridge>
      </LocalIdentityProvider>
    </AuthClientProvider>
  );
}
