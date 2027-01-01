import { afterEach, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import { SecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import { MutationClientContext } from '@platform/sync-engine-client/mutation-client-context';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import type {
  QueryState,
  QueryWatch,
} from '@platform/sync-engine-snapshots-client/query-state';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-snapshots-client/sync-status';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { IdProvider } from '@platform/uuid-client/solid';
import {
  LAST_LOCAL_ACCOUNT_ID_KEY,
  SESSION_TOKEN_KEY,
} from '@product/auth-shared/auth-storage-keys';
import { FriendUserById } from '@product/friends-client/friend-user-screen';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { markWritten } from '@product/moderation-shared/user-written';
import { STORY_PROFILE_VIEW } from '@product/profile-client/profile-social-story.example';
import type { UserProfileViewResult } from '@product/profile-shared/social-result-queries';
import { Handles } from '@product/test-ids-shared/handles';
import { cleanup, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { fakeRowEngine } from './fake-sync-engine';

afterEach(cleanup);

const VIEWER = '5a59aace-737d-4a8b-a4c4-b5ff90ca743e';
const MORGAN = '5a1e0000-0000-4000-8000-000000000003';
const PERSON = {
  id: MORGAN,
  username: markWritten('username', 'morgan'),
  avatar_config: null,
  deleted_at: null,
};
const FRIENDSHIP = {
  status: 'friends',
  incoming_request_id: null,
  outgoing_request_id: null,
};
const ROOM = {
  id: 'space',
  host_account_id: MORGAN,
  host_member_id: MORGAN,
  title: markWritten('spaceTitle', 'Friday chess'),
};
const router = {
  push: () => undefined,
  replace: () => undefined,
  back: () => undefined,
  canGoBack: () => false,
};
const empty = () => ({
  getSnapshot: () => [],
  subscribe: () => () => undefined,
  getHydrated: () => true,
});

type ProfileRead = QueryState<UserProfileViewResult>;

const localRows: Parameters<typeof fakeRowEngine>[0] = (query) => {
  if (/FROM profile\b/.test(query.sql) && query.values.includes(MORGAN))
    return { ...empty(), getSnapshot: () => [PERSON] };
  if (query.sql.includes('FROM friends_friendships'))
    return { ...empty(), getSnapshot: () => [FRIENDSHIP] };
  if (/FROM spaces\b/.test(query.sql))
    return { ...empty(), getSnapshot: () => [ROOM] };
  return empty();
};

function available<T>(
  value: T,
  connection: 'offline' | 'synced'
): QueryState<T> {
  return {
    availability: 'available',
    value,
    pendingWrites: 0,
    freshness: {
      validatedAtMs: 1,
      ageMs: 0,
      sourceAsOfMs: null,
      status: 'fresh',
    },
    sync: { kind: connection },
  };
}

function profileDevice(initial: ProfileRead) {
  const [details, setDetails] = createSignal(initial);
  const [online, setOnline] = createSignal(true);
  const [person, setPerson] = createSignal(MORGAN);
  const [hosting, setHosting] = createSignal(false);
  const refresh = mock(async () => undefined);
  function openQuery<V>(query: { name: string }): QueryWatch<V>;
  function openQuery(query: { name: string }): QueryWatch<unknown> {
    return {
      getSnapshot: () => {
        if (query.name === 'userProfileView') return details();
        if (query.name === 'onlineSpaceHosts' && hosting())
          return available({ spaceIds: [ROOM.id] }, 'synced');
        return { availability: 'reading' };
      },
      subscribe: () => () => undefined,
    };
  }
  const engine = fakeRowEngine(localRows, {
    status: {
      getSnapshot: () => ({
        ...INITIAL_SYNC_STATUS,
        hasEverSynced: true,
        online: online(),
      }),
      subscribe: () => () => undefined,
    },
    subscribeQuery: () => ({
      waitForFirstSync: async () => undefined,
      unsubscribe: () => undefined,
    }),
    openQuery,
    refreshQueries: refresh,
    mutationFeedback: empty,
    unheardRefusals: empty,
  });
  return {
    engine,
    refresh,
    setDetails,
    setHosting,
    setOnline,
    person,
    setPerson,
  };
}

function mountProfile(initial: ProfileRead) {
  const storage = new SecureStorageStore({
    getItem: async () => null,
    setItem: async () => undefined,
    deleteItem: async () => undefined,
  });
  storage.setValue(LAST_LOCAL_ACCOUNT_ID_KEY, VIEWER);
  storage.setValue(SESSION_TOKEN_KEY, 'signed-in');
  const device = profileDevice(initial);
  const { clock, timers } = createHarnessClock();
  const mutations = {
    query: async () => [],
    mutate: async (): Promise<never> => {
      throw new Error('unexpected mutation');
    },
    drain: async () => undefined,
  };
  renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext
        scope="application"
        viewport={{ width: 390, height: 844 }}
        destination={router}
      >
        <ModerationProvider rules={shippedModerationRules()}>
          <SecureStorageStoreProvider value={storage}>
            <IdProvider createId={() => 'id'} random={() => 0.5}>
              <MutationClientContext value={mutations}>
                <SyncEngineProvider value={device.engine}>
                  <FriendUserById userId={device.person()} />
                </SyncEngineProvider>
              </MutationClientContext>
            </IdProvider>
          </SecureStorageStoreProvider>
        </ModerationProvider>
      </TaskContext>
    </ClockProvider>
  ));
  return device;
}

for (const sync of [
  { kind: 'offline' },
  { kind: 'failed', reason: 'error' },
] as const) {
  test(`a cached friend stays named with a retry when details are ${sync.kind}`, () => {
    const { refresh, setDetails } = mountProfile({
      availability: 'not_downloaded',
      sync,
    });
    expect(screen.getByTestId(Handles.friendUserUsername)).toHaveTextContent(
      '@morgan'
    );
    expect(screen.getByText('Friends')).toBeVisible();
    expect(screen.queryByTestId('profile-tabs')).toBeNull();
    expect(screen.queryByTestId(Handles.friendPlay)).toBeNull();
    screen.getByRole('button', { name: 'Try again' }).click();
    expect(refresh).toHaveBeenCalledTimes(1);
    setDetails({
      availability: 'not_downloaded',
      sync: { kind: 'refreshing' },
    });
    flush();
    expect(screen.getByTestId(Handles.friendUserUsername)).toHaveTextContent(
      '@morgan'
    );
    setDetails({ availability: 'denied' });
    flush();
    expect(screen.getByTestId('friend-profile-unavailable')).toBeVisible();
    expect(document.body).not.toHaveTextContent('morgan');
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });
}

function savedProfile(
  userId: string,
  connection: 'offline' | 'synced',
  canViewPresence = true
): ProfileRead {
  return available(
    {
      ...STORY_PROFILE_VIEW,
      userId,
      username: PERSON.username,
      canInviteToSpace: false,
      canViewPresence,
    },
    connection
  );
}

test('a private presence never makes the name wait for a live space', () => {
  mountProfile(savedProfile(MORGAN, 'synced', false));
  expect(screen.getByTestId(Handles.friendUserUsername)).toHaveTextContent(
    '@morgan'
  );
  expect(screen.queryByTestId(Handles.friendPlay)).toBeNull();
  expect(screen.queryByRole('button', { name: 'Join' })).toBeNull();
});

test('a live space is shown only while this profile permits presence', () => {
  const { setDetails, setHosting } = mountProfile({ availability: 'reading' });
  const join = () => screen.queryByRole('button', { name: 'Join' });
  setHosting(true);
  flush();
  expect(join()).toBeNull();
  setDetails(savedProfile(MORGAN, 'synced'));
  flush();
  expect(join()).toBeEnabled();
  expect(screen.getByText('Hosting Friday chess')).toBeVisible();
  setDetails(savedProfile(MORGAN, 'synced', false));
  flush();
  expect(join()).toBeNull();
  expect(screen.queryByText(/Friday chess/)).toBeNull();
});

test('a refresh only restores the current person’s details and drops the warning', () => {
  const { setDetails } = mountProfile(savedProfile('another-person', 'synced'));
  expect(screen.getByTestId(Handles.friendUserUsername)).toHaveTextContent(
    '@morgan'
  );
  expect(screen.queryByTestId('profile-tabs')).toBeNull();
  expect(screen.queryByText(/Portland/)).toBeNull();
  expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled();
  setDetails(savedProfile(MORGAN, 'offline'));
  flush();
  expect(screen.getByText(/Portland/)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled();
  setDetails(savedProfile(MORGAN, 'synced'));
  flush();
  expect(screen.getByTestId('profile-tabs')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
});

test('going offline during a read shows the cached identity only for the current person', () => {
  const { setOnline, setPerson } = mountProfile({ availability: 'reading' });
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  setOnline(false);
  flush();
  expect(screen.getByTestId(Handles.friendUserUsername)).toHaveTextContent(
    '@morgan'
  );
  expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled();
  setPerson('another-person');
  flush();
  expect(screen.getByTestId('friend-profile-load-error')).toBeVisible();
  expect(document.body).not.toHaveTextContent('morgan');
});
