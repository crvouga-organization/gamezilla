import { afterEach, expect, test } from 'bun:test';
import { LocalDbReadyProvider } from '@product/app-env-client/local-db-ready-context';
import {
  DEVICE_BOOTSTRAP_TTL_MS,
  DeviceEntityBootstrap,
} from '@product/app-root-client/device-bootstrap';
import {
  DEVICE_ID_KEY,
  LAST_LOCAL_ACCOUNT_ID_KEY,
} from '@product/auth-shared/auth-storage-keys';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { LoggerProvider } from '@platform/logger-client/solid';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import { createInMemorySecureStorage } from '@platform/secure-storage-shared/impl-memory';
import {
  createSecureStorageStore,
  type SecureStorageStore,
} from '@platform/secure-storage-shared/secure-storage-store';
import type { MutationClient } from '@platform/sync-engine-client/create-mutation-client';
import { MutationClientContext } from '@platform/sync-engine-client/mutation-client-context';
import { IdProvider } from '@platform/uuid-client/solid';
import { cleanup, render, waitFor } from '@solidjs/testing-library';

afterEach(cleanup);

async function settle(): Promise<void> {
  for (let i = 0; i < 40; i++) await Promise.resolve();
}

function stubMutationClient(onMutate: () => void): MutationClient {
  return {
    query: async () => [],
    mutate: async () => {
      onMutate();
      return { ok: true, mutationId: 'm-1' };
    },
    drain: async () => undefined,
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
