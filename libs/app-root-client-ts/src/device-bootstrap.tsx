import { useLocalDbReady } from '@libs/app-env-client-ts/local-db-ready-context';
import { useAccountIdRead } from '@libs/auth-client-ts/use-current-account-id';
import { useDeviceId } from '@libs/auth-client-ts/use-device-id';
import { deferredModule } from '@pkgs/async-root-shared-ts/deferred';
import { useClock } from '@pkgs/clock-client-ts/solid';
import { useLogger } from '@pkgs/logger-client-ts/solid';
import { useSecureStorageStore } from '@pkgs/secure-storage-root-client-ts/solid';
import type { SecureStorageStore } from '@pkgs/secure-storage-root-shared-ts/secure-storage-store';
import { useMutationClient } from '@pkgs/sync-engine-client-ts/mutation-client-context';
import { useBrowserOpening } from '@pkgs/ui-shell-client-ts/opening';
import type { JSX } from '@solidjs/web';
import { createEffect } from 'solid-js';

export const DEVICE_BOOTSTRAP_TTL_MS = 24 * 60 * 60 * 1000;

const DEVICE_BOOTSTRAP_STORAGE_PREFIX = 'device_ensured.';

const ENSURE_DEVICE_ENTITY = deferredModule(
  () => import('@libs/auth-client-ts/ensure-device-entity')
);

function cacheKey(accountId: string, deviceId: string): string {
  return `${DEVICE_BOOTSTRAP_STORAGE_PREFIX}${accountId}.${deviceId}`;
}

async function readEnsuredAt(
  store: SecureStorageStore,
  key: string
): Promise<number | null> {
  try {
    const raw = await store.storage.getItem(key);
    if (raw === null) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

async function writeEnsuredAt(
  store: SecureStorageStore,
  key: string,
  timestampMs: number
): Promise<void> {
  try {
    await store.write(key, String(timestampMs));
  } catch {
    return;
  }
}

export async function wasDeviceRecentlyEnsured(args: {
  readonly store: SecureStorageStore;
  readonly accountId: string | null;
  readonly deviceId: string;
  readonly nowMs: number;
}): Promise<boolean> {
  if (args.accountId === null || args.accountId.length === 0) return false;
  if (args.deviceId.length === 0) return false;
  const ensuredAt = await readEnsuredAt(
    args.store,
    cacheKey(args.accountId, args.deviceId)
  );
  return (
    ensuredAt !== null &&
    args.nowMs >= ensuredAt &&
    args.nowMs - ensuredAt < DEVICE_BOOTSTRAP_TTL_MS
  );
}

export async function markDeviceEnsured(args: {
  readonly store: SecureStorageStore;
  readonly accountId: string | null;
  readonly deviceId: string;
  readonly nowMs: number;
}): Promise<void> {
  if (args.accountId === null || args.accountId.length === 0) return;
  if (args.deviceId.length === 0) return;
  await writeEnsuredAt(
    args.store,
    cacheKey(args.accountId, args.deviceId),
    args.nowMs
  );
}

export function DeviceEntityBootstrap(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const client = useMutationClient();
  const log = useLogger('device-bootstrap');
  const opening = useBrowserOpening();
  const dbReady = useLocalDbReady();
  const account = useAccountIdRead();
  const deviceId = useDeviceId();
  const store = useSecureStorageStore();
  const clock = useClock();
  let startedKey: string | null = null;
  createEffect(
    () => ({
      ready: dbReady(),
      hydrated: account.isHydrated(),
      accountId: account.value(),
      deviceId: deviceId(),
    }),
    ({ ready, hydrated, accountId, deviceId: currentDeviceId }) => {
      if (!ready || !hydrated || currentDeviceId.length === 0) return;
      const key =
        accountId !== null ? `${accountId}:${currentDeviceId}` : '__anon__';
      if (startedKey === key) return;
      startedKey = key;
      const run = (): void => {
        void (async () => {
          const recentlyEnsured = await wasDeviceRecentlyEnsured({
            store,
            accountId,
            deviceId: currentDeviceId,
            nowMs: clock.now(),
          });
          if (recentlyEnsured) return;
          const { EnsureDeviceEntity } = await ENSURE_DEVICE_ENTITY.load();
          await new EnsureDeviceEntity(client).run();
          await markDeviceEnsured({
            store,
            accountId,
            deviceId: currentDeviceId,
            nowMs: clock.now(),
          });
        })().catch((error: unknown) => {
          log.warn('device bootstrap failed', { error: String(error) });
        });
      };
      if (opening === null) run();
      else opening.afterReveal(run);
    }
  );
  return <>{props.children}</>;
}
