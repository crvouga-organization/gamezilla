import { afterEach, describe, expect, test } from 'bun:test';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import { createLocalSyncStatusStore } from '@platform/sync-engine-snapshots-client/local-sync-status';
import {
  FeedbackRecorder,
  type UiCue,
} from '@platform/ui-semantic-client/testing';
import { useFriendsListPresenceCues } from '@product/friends-client/use-friend-presence-cues';
import {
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
const PROFILES = FRIENDS.map((userId) => ({
  userId,
  username: markWritten('username', userId),
  avatarConfig: null,
  friendsSince: '2024-01-01T00:00:00.000Z',
}));
const OPENED_AT = Date.UTC(2024, 5, 1, 0, 0, 2);
const SERVER_AHEAD_MS = 5_000;

function liveSpace(since: number, hosting = true) {
  return { spaceId: 'friday', hosting, since: new Date(since).toISOString() };
}

function readingOf(...live: readonly string[]) {
  return new Map(live.map((id) => [id, liveSpace(OPENED_AT + 1)]));
}

function tabVisibility() {
  let visible = true;
  const listeners = new Set<() => void>();
  return {
    isVisible: () => visible,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    show(next: boolean) {
      visible = next;
      for (const listener of listeners) listener();
      flush();
    },
  };
}

function mountFriendsList(hasSynced = true) {
  const time = createHarnessClock({ startMs: OPENED_AT - SERVER_AHEAD_MS });
  const visibility = tabVisibility();
  const sync = createLocalSyncStatusStore();
  sync.patch({
    connection: 'connected',
    hasSynced,
    serverAheadMs: SERVER_AHEAD_MS,
  });
  const engine = fakeRowEngine(
    () => {
      throw new Error('Presence cues should use the list’s existing reads');
    },
    { status: sync.status }
  );
  const [live, setLive] = createSignal<ReturnType<typeof readingOf>>();
  const cues: UiCue[] = [];
  function Probe() {
    useFriendsListPresenceCues({
      friends: () => PROFILES,
      live: () => live() ?? readingOf(),
      isLoading: () => live() === undefined,
    });
    return null;
  }
  render(() => (
    <ClockProvider
      clock={time.clock}
      timers={time.timers}
      visibility={visibility}
    >
      <SyncEngineProvider value={engine}>
        <FeedbackRecorder record={(cue) => cues.push(cue)}>
          <Probe />
        </FeedbackRecorder>
      </SyncEngineProvider>
    </ClockProvider>
  ));
  return {
    cues,
    clock: time.clock,
    show: visibility.show,
    read: (reading: ReturnType<typeof readingOf> | undefined) => {
      setLive(reading);
      flush();
    },
    connected: (on: boolean) => {
      sync.patch({ connection: on ? 'connected' : 'disconnected' });
      flush();
    },
    finishSync: () => {
      sync.patch({ hasSynced: true });
      flush();
    },
  };
}

test('a late answer about an existing space is silent but its departure and a new start are heard', () => {
  const list = mountFriendsList();
  list.read(readingOf());
  list.clock.advance(10_000);
  list.read(new Map([['bob', liveSpace(OPENED_AT - 1)]]));
  expect(list.cues).toEqual([]);
  list.read(readingOf());
  expect(list.cues).toEqual(['friend-offline']);
  list.read(new Map([['bob', liveSpace(OPENED_AT + 10_000)]]));
  expect(list.cues).toEqual(['friend-offline', 'friend-online']);
});

test('a new guest is heard once alongside a host already live at opening', () => {
  const list = mountFriendsList();
  list.read(readingOf());
  list.clock.advance(1);
  list.read(
    new Map([
      ['bob', liveSpace(OPENED_AT)],
      ['carol', liveSpace(OPENED_AT + 1, false)],
    ])
  );
  expect(list.cues).toEqual(['friend-online']);
});

test('a host returning to the same space after an observed departure is heard', () => {
  const list = mountFriendsList();
  const room = new Map([['bob', liveSpace(OPENED_AT)]]);
  list.read(readingOf());
  list.read(room);
  expect(list.cues).toEqual([]);
  list.read(readingOf());
  list.read(undefined);
  list.read(readingOf());
  list.read(room);
  expect(list.cues).toEqual(['friend-offline', 'friend-online']);
});

test('only activity after the first sync can sound as a new arrival', () => {
  const list = mountFriendsList(false);
  list.read(readingOf());
  list.clock.advance(1_000);
  list.finishSync();
  list.read(readingOf('bob'));
  expect(list.cues).toEqual([]);
  list.clock.advance(1);
  list.read(readingOf('bob').set('carol', liveSpace(OPENED_AT + 1_001)));
  expect(list.cues).toEqual(['friend-online']);
});

test('returning to the list skips changes while hidden and late updates from that time', () => {
  const list = mountFriendsList();
  list.read(readingOf());
  list.show(false);
  list.clock.advance(2_000);
  list.read(readingOf('bob'));
  list.show(true);
  list.read(readingOf('bob', 'carol'));
  expect(list.cues).toEqual([]);
  list.clock.advance(1);
  list.read(
    readingOf('bob', 'carol').set('dave', liveSpace(OPENED_AT + 2_001))
  );
  expect(list.cues).toEqual(['friend-online']);
});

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
    list.read(
      new Map([['bob', { ...liveSpace(OPENED_AT + 2), spaceId: 'saturday' }]])
    );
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
    const before = friendPresence(FRIENDS, readingOf('bob'), OPENED_AT);
    const after = friendPresence(FRIENDS, readingOf('carol'), OPENED_AT);
    expect(presenceChange(before, after)).toBe('online');
  });

  test('is waiting until the first reading, and starts over when disconnected', () => {
    const live = {
      connected: true,
      presence: friendPresence(FRIENDS, readingOf('bob'), OPENED_AT),
    };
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
