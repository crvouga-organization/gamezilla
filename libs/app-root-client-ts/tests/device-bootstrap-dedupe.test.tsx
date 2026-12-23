import { afterEach, expect, test } from 'bun:test';
import { LocalDbReadyProvider } from '@libs/app-env-client-ts/local-db-ready-context';
import {
  DEVICE_BOOTSTRAP_TTL_MS,
  DeviceEntityBootstrap,
} from '@libs/app-root-client-ts/device-bootstrap';
import {
  DEVICE_ID_KEY,
  LAST_LOCAL_ACCOUNT_ID_KEY,
} from '@libs/auth-shared-ts/auth-storage-keys';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { LoggerProvider } from '@pkgs/logger-client-ts/solid';
import { createNoopLogger } from '@pkgs/logger-shared-ts/logger';
import { SecureStorageStoreProvider } from '@pkgs/secure-storage-root-client-ts/solid';
import { createInMemorySecureStorage } from '@pkgs/secure-storage-root-shared-ts/impl-memory';
import {
  createSecureStorageStore,
  type SecureStorageStore,
} from '@pkgs/secure-storage-root-shared-ts/secure-storage-store';
import type { MutationClient } from '@pkgs/sync-engine-client-ts/create-mutation-client';
import { MutationClientContext } from '@pkgs/sync-engine-client-ts/mutation-client-context';
import { IdProvider } from '@pkgs/uuid-client-ts/solid';
import { cleanup, render, waitFor } from '@solidjs/testing-library';

afterEach(cleanup);

async function settle(): Promise<void> {
  for (let i = 0; i < 40; i++) await Promise.resolve();
}

function stubMutationClient(onMutate: () => void): MutationClient {
  return {
    query: () => Promise.resolve([]),
    mutate: () => {
      onMutate();
      return Promise.resolve({ ok: true, mutationId: 'm-1' });
    },
    drain: () => Promise.resolve(undefined),
  };
}

async function mountBootstrap(args: {
  readonly store: SecureStorageStore;
  readonly accountId: string;
  readonly deviceId: string;
  readonly nowMs: number;
  readonly onMutate: () => void;
}) {
  const time = createHarnessClock({ startMs: args.nowMs });
  await args.store.write(LAST_LOCAL_ACCOUNT_ID_KEY, args.accountId);
  await args.store.write(DEVICE_ID_KEY, args.deviceId);
  const client = stubMutationClient(args.onMutate);
  const view = render(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <IdProvider createId={() => 'id-1'} random={() => 0.5}>
        <LoggerProvider value={createNoopLogger()}>
          <SecureStorageStoreProvider value={args.store}>
            <LocalDbReadyProvider value={() => true}>
              <MutationClientContext value={client}>
                <DeviceEntityBootstrap>{null}</DeviceEntityBootstrap>
              </MutationClientContext>
            </LocalDbReadyProvider>
          </SecureStorageStoreProvider>
        </LoggerProvider>
      </IdProvider>
    </ClockProvider>
  ));
  await settle();
  return view;
}

test('DeviceEntityBootstrap deduplicates ensureDeviceMutation on warm boot within 24 hours', async () => {
  const store = createSecureStorageStore(createInMemorySecureStorage());
  let calls = 0;
  const startMs = 10_000_000;
  const accountA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const accountB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const deviceUuid = '11111111-1111-4111-8111-111111111111';

  const boot1 = await mountBootstrap({
    store,
    accountId: accountA,
    deviceId: deviceUuid,
    nowMs: startMs,
    onMutate: () => {
      calls += 1;
    },
  });
  await waitFor(() => expect(calls).toBe(1));
  await settle();
  boot1.unmount();

  const boot2 = await mountBootstrap({
    store,
    accountId: accountA,
    deviceId: deviceUuid,
    nowMs: startMs + 60 * 60 * 1000,
    onMutate: () => {
      calls += 1;
    },
  });
  expect(calls).toBe(1);
  boot2.unmount();

  const boot3 = await mountBootstrap({
    store,
    accountId: accountB,
    deviceId: deviceUuid,
    nowMs: startMs + 60 * 60 * 1000,
    onMutate: () => {
      calls += 1;
    },
  });
  await waitFor(() => expect(calls).toBe(2));
  await settle();
  boot3.unmount();

  const boot4 = await mountBootstrap({
    store,
    accountId: accountA,
    deviceId: deviceUuid,
    nowMs: startMs + DEVICE_BOOTSTRAP_TTL_MS + 1,
    onMutate: () => {
      calls += 1;
    },
  });
  await waitFor(() => expect(calls).toBe(3));
  boot4.unmount();
});
