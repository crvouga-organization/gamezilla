import { deferredModule } from '@platform/async-shared/deferred';
import {
  startLater,
  untilItWorks,
} from '@platform/async-shared/until-it-works';
import { useClock, useTimers } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { useLogger } from '@platform/logger-client/solid';
import { useSecureStorageStore } from '@platform/secure-storage-client/solid';
import type { SecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { useLocalDbReady } from '@product/app-env-client/local-db-ready-context';
import { useAccountIdRead } from '@product/auth-client/use-current-account-id';
import { useDeviceId } from '@product/auth-client/use-device-id';
import { useBrowserOpening } from '@product/ui-shell-client/opening';
import type { JSX } from '@solidjs/web';

export const DEVICE_BOOTSTRAP_TTL_MS = 24 * 60 * 60 * 1000;

const DEVICE_BOOTSTRAP_STORAGE_PREFIX = 'device_ensured.';

const ENSURE_DEVICE_ENTITY = deferredModule(
  () => import('@product/auth-client/ensure-device-entity')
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

async function wasDeviceRecentlyEnsured(args: {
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

async function markDeviceEnsured(args: {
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

type BootstrappedDevice = {
  readonly accountId: string | null;
  readonly deviceId: string;
};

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
  const timers = useTimers();
  const ensureDevice = async (
    device: BootstrappedDevice,
    isWanted: () => boolean
  ): Promise<void> => {
    const known = { ...device, store };
    if (await wasDeviceRecentlyEnsured({ ...known, nowMs: clock.now() }))
      return;
    const { EnsureDeviceEntity } = await ENSURE_DEVICE_ENTITY.load();
    if (!isWanted()) return;
    await new EnsureDeviceEntity(client).run();
    await markDeviceEnsured({ ...known, nowMs: clock.now() });
  };
  createSteadyEffect(
    (): BootstrappedDevice | null =>
      dbReady() && account.isHydrated() && deviceId().length > 0
        ? { accountId: account.value(), deviceId: deviceId() }
        : null,
    (device) => {
      if (device === null) return;
      return startLater(opening?.afterReveal ?? null, () =>
        untilItWorks({
          timers,
          work: (isWanted) => ensureDevice(device, isWanted),
          failed: (error, failures) => {
            if (failures > 1) return;
            log.warn('device bootstrap failed', { error: String(error) });
          },
        })
      );
    }
  );
  return <>{props.children}</>;
}
