import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import { SecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import type { MutationClient } from '@platform/sync-engine-client/create-mutation-client';
import { MutationClientContext } from '@platform/sync-engine-client/mutation-client-context';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-snapshots-client/sync-status';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { IdProvider } from '@platform/uuid-client/solid';
import { AuthClientProvider } from '@product/auth-client/auth-client-provider';
import {
  LAST_LOCAL_ACCOUNT_ID_KEY,
  SESSION_TOKEN_KEY,
} from '@product/auth-shared/auth-storage-keys';
import {
  PlayWithFriend,
  PlayWithFriendView,
} from '@product/friends-client/play-with-friend';
import '@product/spaces-client/local-solo-space-actions';
import '@product/spaces-shared/start-space-mutation';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { type ComponentProps, createSignal, flush } from 'solid-js';
import { fakeRowEngine } from './fake-sync-engine';

afterEach(cleanup);

const ME = '0b8f6c52-6a0b-4d9e-9c3e-2f1f5d0a7c11';
const FRIEND = '5a1e0000-0000-4000-8000-000000000003';

function signedInPort(): ComponentProps<typeof AuthClientProvider>['port'] {
  const done = () => Promise.resolve();
  return {
    provider: 'test',
    session: {
      getSnapshot: () => ({ isHydrated: true, session: null, error: null }),
      subscribe: () => () => undefined,
      refresh: done,
    },
    signIn: done,
    requestEmailLink: done,
    signInWithEmailLink: done,
    signOut: done,
    signOutEverywhere: done,
    listIdentities: () => Promise.resolve([]),
    prepareLink: done,
    linkProvider: done,
    unlinkProvider: () => Promise.resolve([]),
    createSeparateAccount: done,
    getFreshToken: () => Promise.resolve(null),
  };
}

function recordedChanges(refuses: string | undefined) {
  const changes: unknown[] = [];
  const client: MutationClient = {
    query: async () => [],
    drain: async () => undefined,
    mutate: async (mutation, args) => {
      changes.push([mutation.name, args]);
      if (mutation.name !== refuses)
        return { ok: true, mutationId: 'mutation' };
      return {
        ok: false,
        failures: [
          {
            rule: 'space-permission',
            code: 'SPACE_PERMISSION_DENIED',
            message: 'refused',
          },
        ],
      };
    },
  };
  return { changes, client };
}

function engineHosting(spaceId: string | null) {
  const always = { subscribe: () => () => undefined };
  return fakeRowEngine(
    (query) => {
      const hosted = /^\s*SELECT id FROM spaces\b/.test(query.sql);
      const rows = hosted && spaceId !== null ? [{ id: spaceId }] : [];
      return { ...always, getSnapshot: () => rows, getHydrated: () => true };
    },
    {
      status: { ...always, getSnapshot: () => INITIAL_SYNC_STATUS },
      subscribeQuery: () => ({
        unsubscribe: () => undefined,
        waitForFirstSync: async () => undefined,
      }),
      subscribeQueries: () => ({
        ready: Promise.resolve(true),
        unsubscribe: () => undefined,
      }),
    }
  );
}

function signedInStorage() {
  const stored: Record<string, string> = {
    [LAST_LOCAL_ACCOUNT_ID_KEY]: ME,
    [SESSION_TOKEN_KEY]: 'session-token',
  };
  return new SecureStorageStore({
    getItem: async (key: string) => stored[key] ?? null,
    setItem: async () => undefined,
    deleteItem: async () => undefined,
  });
}

function openProfile(world: {
  readonly hosting: string | null;
  readonly refuses?: string;
}) {
  const { clock, timers } = createHarnessClock();
  const visited: unknown[] = [];
  const { changes, client } = recordedChanges(world.refuses);
  const engine = engineHosting(world.hosting);
  const storage = signedInStorage();
  renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext
        scope="messages"
        viewport={{ width: 390, height: 844 }}
        destination={{
          push: (to) => visited.push(to),
          replace: () => undefined,
          back: () => undefined,
          canGoBack: () => false,
        }}
      >
        <SecureStorageStoreProvider value={storage}>
          <AuthClientProvider port={signedInPort()}>
            <IdProvider createId={() => 'new-space'} random={() => 0.5}>
              <MutationClientContext value={client}>
                <SyncEngineProvider value={engine}>
                  <PlayWithFriend userId={FRIEND} name="@bob" />
                </SyncEngineProvider>
              </MutationClientContext>
            </IdProvider>
          </AuthClientProvider>
        </SecureStorageStoreProvider>
      </TaskContext>
    </ClockProvider>
  ));
  flush();
  return { visited, changes };
}

async function pressPlay(times = 1): Promise<void> {
  const button = screen.getByRole('button', { name: 'Play with @bob' });
  for (let press = 0; press < times; press += 1) fireEvent.click(button);
  for (let turn = 0; turn < 200; turn += 1) {
    await Promise.resolve();
    flush();
  }
}

test('Play starts a space, invites the friend and opens it', async () => {
  const { visited, changes } = openProfile({ hosting: null });
  await pressPlay();
  expect(changes).toEqual([
    ['startSpace', { spaceId: 'new-space' }],
    ['addSpaceUser', { spaceId: 'new-space', userId: FRIEND }],
  ]);
  expect(visited).toEqual(['/space/new-space']);
  expect(screen.getByTestId('toast').textContent).toContain('Invited @bob');
});

test('Play uses the space already open, and pressing twice invites once', async () => {
  const { visited, changes } = openProfile({ hosting: 'my-space' });
  await pressPlay(2);
  expect(changes).toEqual([
    ['addSpaceUser', { spaceId: 'my-space', userId: FRIEND }],
  ]);
  expect(visited).toEqual(['/space/my-space']);
});

test('an invite that cannot be made keeps the person where they are and says so', async () => {
  const { visited } = openProfile({
    hosting: 'my-space',
    refuses: 'addSpaceUser',
  });
  await pressPlay();
  expect(visited).toEqual([]);
  const said = screen.getByTestId('toast').textContent;
  expect(said).toContain("Couldn't start a game");
  expect(said).not.toContain('Invited');
});

test('until it is known that a friend may be asked, Play holds its place and does nothing', () => {
  const [play, setPlay] = createSignal<null | (() => Promise<undefined>)>(null);
  let asked = 0;
  const { clock, timers } = createHarnessClock();
  renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext scope="messages" viewport={{ width: 390, height: 844 }}>
        <PlayWithFriendView name="@bob" play={play()} />
      </TaskContext>
    </ClockProvider>
  ));
  const button = () => screen.getByRole('button', { name: 'Play with @bob' });
  expect(button()).toBeDisabled();
  fireEvent.click(button());
  setPlay(() => async () => {
    asked += 1;
    return undefined;
  });
  flush();
  expect(button()).toBeEnabled();
  expect(asked).toBe(0);
  fireEvent.click(button());
  flush();
  expect(asked).toBe(1);
});
