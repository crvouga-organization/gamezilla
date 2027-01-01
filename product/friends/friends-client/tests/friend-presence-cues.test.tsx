import { afterEach, describe, expect, test } from 'bun:test';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-snapshots-client/sync-status';
import {
  FeedbackRecorder,
  type UiCue,
} from '@platform/ui-semantic-client/testing';
import {
  useFriendPresenceCues,
  useFriendsListPresenceCues,
} from '@product/friends-client/use-friend-presence-cues';
import {
  type FriendPresence,
  friendPresence,
  presenceChange,
  watchFriendPresence,
} from '@product/friends-client/watch-friend-presence';
import { markWritten } from '@product/moderation-shared/user-written';

import { cleanup, render } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { fakeRowEngine } from './fake-sync-engine';

afterEach(cleanup);

const FRIENDS = ['bob', 'carol', 'dave'];
const OPENED_AT = Date.UTC(2024, 5, 1, 0, 0, 2);
const SERVER_AHEAD_MS = 5_000;

function liveSpace(since: number, hosting = true) {
  return { spaceId: 'friday', hosting, since: new Date(since).toISOString() };
}

function openCachedList() {
  const time = createHarnessClock({ startMs: OPENED_AT - SERVER_AHEAD_MS });
  const engine = fakeRowEngine(
    () => {
      throw new Error('Presence cues should use the list’s existing reads');
    },
    {
      status: {
        getSnapshot: () => ({
          ...INITIAL_SYNC_STATUS,
          connection: 'connected',
          hasSynced: true,
          serverAheadMs: SERVER_AHEAD_MS,
        }),
        subscribe: () => () => undefined,
      },
    }
  );
  const friends = FRIENDS.map((userId) => ({
    userId,
    username: markWritten('username', userId),
    avatarConfig: null,
    friendsSince: '2024-01-01T00:00:00.000Z',
  }));
  const [live, setLive] = createSignal(new Map<string, ReturnType<typeof liveSpace>>());
  const cues: UiCue[] = [];
  function Probe() {
    useFriendsListPresenceCues({ friends: () => friends, live, isLoading: () => false });
    return null;
  }
  render(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <SyncEngineProvider value={engine}>
        <FeedbackRecorder record={(cue) => cues.push(cue)}>
          <Probe />
        </FeedbackRecorder>
      </SyncEngineProvider>
    </ClockProvider>
  ));
  return {
    cues,
    read: (...entries: [string, ReturnType<typeof liveSpace>][]) => {
      setLive(new Map(entries));
      flush();
    },
    clock: time.clock,
  };
}

test('a late answer about an existing space is silent but its departure and a new start are heard', () => {
  const list = openCachedList();
  list.clock.advance(10_000);
  list.read(['bob', liveSpace(OPENED_AT - 1)]);
  expect(list.cues).toEqual([]);
  list.read();
  expect(list.cues).toEqual(['friend-offline']);
  list.read(['bob', liveSpace(OPENED_AT + 10_000)]);
  expect(list.cues).toEqual(['friend-offline', 'friend-online']);
});

test('an arrival just after opening is heard once even alongside an existing host', () => {
  const list = openCachedList();
  list.clock.advance(1);
  list.read(['bob', liveSpace(OPENED_AT)], ['carol', liveSpace(OPENED_AT + 1, false)]);
  expect(list.cues).toEqual(['friend-online']);
});

function readingOf(...live: readonly string[]): FriendPresence {
  return friendPresence(
    FRIENDS,
    new Map(live.map((id) => [id, liveSpace(OPENED_AT + 1)])),
    OPENED_AT
  );
}

function mountFriendsList() {
  const [connected, writeConnected] = createSignal(true);
  const [presence, writePresence] = createSignal<FriendPresence | undefined>(
    undefined
  );
  const cues: UiCue[] = [];
  function Probe() {
    useFriendPresenceCues({ connected, presence });
    return null;
  }
  render(() => (
    <FeedbackRecorder record={(cue) => cues.push(cue)}>
      <Probe />
    </FeedbackRecorder>
  ));
  return {
    cues,
    read: (reading: FriendPresence | undefined) => {
      writePresence(reading);
      flush();
    },
    connected: (on: boolean) => {
      writeConnected(on);
      flush();
    },
  };
}

describe("a friend going live or leaving while Alice's friends list is open", () => {
  test('is heard as online when a friend newly appears in a live room', () => {
    const list = mountFriendsList();
    list.read(readingOf());
    list.read(readingOf('bob'));
    expect(list.cues).toEqual(['friend-online']);
  });

  test('is heard as offline when a friend leaves every live room', () => {
    const list = mountFriendsList();
    list.read(readingOf('bob'));
    list.read(readingOf());
    expect(list.cues).toEqual(['friend-offline']);
  });

  test('is one sound for friends arriving together', () => {
    const list = mountFriendsList();
    list.read(readingOf());
    list.read(readingOf('bob', 'carol', 'dave'));
    expect(list.cues).toEqual(['friend-online']);
  });

  test('is one sound for friends leaving together', () => {
    const list = mountFriendsList();
    list.read(readingOf('bob', 'carol', 'dave'));
    list.read(readingOf());
    expect(list.cues).toEqual(['friend-offline']);
  });

  test('is silent for a friend moving between rooms', () => {
    const list = mountFriendsList();
    list.read(readingOf('bob'));
    list.read(readingOf('bob'));
    expect(list.cues).toEqual([]);
  });

  test('is silent for the list as first read, however many are live', () => {
    const list = mountFriendsList();
    list.read(undefined);
    expect(list.cues).toEqual([]);
    list.read(readingOf('bob', 'carol'));
    expect(list.cues).toEqual([]);
  });

  test('is silent for the catch-up after the connection comes back', () => {
    const list = mountFriendsList();
    list.read(readingOf('bob'));
    list.connected(false);
    list.read(readingOf('carol'));
    list.connected(true);
    expect(list.cues).toEqual([]);
    list.read(readingOf('carol', 'dave'));
    expect(list.cues).toEqual(['friend-online']);
  });
});

describe('what two readings of the friends list mean for the ear', () => {
  test('only friends known to both readings can come or go', () => {
    const before = new Map([['bob', 'online']] as const);
    const after = new Map([['carol', 'online']] as const);
    expect(presenceChange(before, after)).toBeNull();
  });

  test('a friend arriving wins over one leaving in the same batch', () => {
    expect(presenceChange(readingOf('bob'), readingOf('carol'))).toBe('online');
  });

  test('is waiting until the first reading, and starts over when disconnected', () => {
    const live = { connected: true, presence: readingOf('bob') };
    expect(watchFriendPresence(undefined, live)).toEqual({
      known: live.presence,
      change: null,
    });
    expect(
      watchFriendPresence(live.presence, { ...live, presence: undefined })
    ).toEqual({ known: live.presence, change: null });
    expect(
      watchFriendPresence(live.presence, { ...live, connected: false })
    ).toEqual({ known: undefined, change: null });
  });
});
