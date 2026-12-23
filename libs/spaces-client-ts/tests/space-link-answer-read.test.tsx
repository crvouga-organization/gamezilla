import { afterEach, expect, test } from 'bun:test';
import { AuthClientProvider } from '@libs/auth-client-ts/auth-client-provider';
import { LAST_LOCAL_ACCOUNT_ID_KEY } from '@libs/auth-shared-ts/auth-storage-keys';
import { useSpaceJoinSnapshot } from '@libs/spaces-client-ts/use-space-join-snapshot';
import type { SpaceJoinSnapshot } from '@libs/spaces-shared-ts/resolve-space-join-snapshot';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { SecureStorageStoreProvider } from '@pkgs/secure-storage-root-client-ts/solid';
import { createInMemorySecureStorage } from '@pkgs/secure-storage-root-shared-ts/impl-memory';
import { createSecureStorageStore } from '@pkgs/secure-storage-root-shared-ts/secure-storage-store';
import { SyncEngineProvider } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import { IdProvider } from '@pkgs/uuid-client-ts/solid';
import { cleanup } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { handAnsweredReads } from './hand-answered-reads';
import { stubAuthPort } from './stub-auth-port';

afterEach(cleanup);

const DEVICE = '3d0e27fc-0f4b-4a29-9d6b-6c1b3b0c7a11';

const OPEN_SPACE = {
  host_id: 'phone-of-the-host',
  host_member_id: 'host',
  host_account_id: 'host',
  stopped_at: null,
  visibility: 'public',
  deleted_at: null,
};

function openLink({ othersAsked = false } = {}) {
  const reads = handAnsweredReads('spaces');
  const store = createSecureStorageStore(createInMemorySecureStorage());
  store.setValue(LAST_LOCAL_ACCOUNT_ID_KEY, 'guest');
  const [answered, setAnswered] = createSignal(false);
  let snapshot: (() => SpaceJoinSnapshot) | undefined;
  function Page() {
    snapshot = useSpaceJoinSnapshot('space', answered);
    return null;
  }
  function RestOfTheScreen() {
    if (othersAsked) useSpaceJoinSnapshot('space', () => true);
    return null;
  }
  renderWithI18n(() => (
    <ClockProvider clock={reads.clock} timers={reads.timers}>
      <IdProvider createId={() => DEVICE} random={() => 0.5}>
        <SecureStorageStoreProvider value={store}>
          <AuthClientProvider port={stubAuthPort()}>
            <SyncEngineProvider value={reads.engine}>
              <Page />
              <RestOfTheScreen />
            </SyncEngineProvider>
          </AuthClientProvider>
        </SecureStorageStoreProvider>
      </IdProvider>
    </ClockProvider>
  ));
  const shown: string[] = [];
  const look = (): void => {
    const status = snapshot?.().status ?? 'nothing';
    if (shown.at(-1) !== status) shown.push(status);
  };
  return {
    shown,
    reads,
    readEverything: () => reads.answerInTurn(look),
    serverAnswers: (): void => {
      setAnswered(true);
      flush();
      look();
    },
  };
}

test('an open space is opening until the device has read the answer, never missing', async () => {
  const link = openLink();
  await link.readEverything();
  link.reads.store(OPEN_SPACE);
  link.serverAnswers();
  await link.readEverything();
  expect(link.shown).toEqual(['loading', 'live']);
});

test('a read that was under way when the answer arrived does not make an open space missing', async () => {
  const link = openLink();
  await link.readEverything();
  link.reads.startReadingAgain();
  link.reads.store(OPEN_SPACE);
  link.serverAnswers();
  await link.readEverything();
  expect(link.shown).toEqual(['loading', 'live']);
});

test('what others on the screen read before the answer does not make an open space missing', async () => {
  const link = openLink({ othersAsked: true });
  await link.readEverything();
  link.reads.store(OPEN_SPACE);
  link.serverAnswers();
  await link.readEverything();
  expect(link.shown).toEqual(['loading', 'live']);
});

test('a space that does not exist is missing once a read after the answer found nothing', async () => {
  const link = openLink();
  await link.readEverything();
  link.serverAnswers();
  expect(link.shown).toEqual(['loading']);
  await link.readEverything();
  expect(link.shown).toEqual(['loading', 'missing']);
});

test('a space the device already knows stays open while the answer arrives', async () => {
  const link = openLink();
  link.reads.store(OPEN_SPACE);
  await link.readEverything();
  link.serverAnswers();
  await link.readEverything();
  expect(link.shown).toEqual(['loading', 'live']);
});
