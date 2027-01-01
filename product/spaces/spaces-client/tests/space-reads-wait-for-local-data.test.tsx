import { afterEach, describe, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import type { SyncEngine } from '@platform/sync-engine-client/sync-engine-port';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-snapshots-client/sync-status';
import { Observation } from '@platform/ui-evidence-client/testing';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { storedText } from '@product/moderation-shared/user-written';
import { FriendLiveSpaceJoin } from '@product/spaces-client/friend-live-space';
import { useFriendLiveSpace } from '@product/spaces-client/use-friend-live-space';
import { useIsFriendOfHostLocal } from '@product/spaces-client/use-is-friend-of-host-local';
import { useLiveSpaceTitles } from '@product/spaces-client/use-live-space-titles';
import { useLiveSpacesByPerson } from '@product/spaces-client/use-live-spaces-by-person';
import { useSpaceTitle } from '@product/spaces-client/use-space-column';
import { useSpaceHostUsername } from '@product/spaces-client/use-space-host-username';
import { useHasSpaceUserLocal } from '@product/spaces-client/use-space-join-access-flags';

import { cleanup, screen } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { flush } from 'solid-js';
import { syncEngineDouble, watchRows } from './sync-engine-double';

afterEach(cleanup);

const SPACE = 'space-1';
const HOST = 'host-1';
const FRIEND = 'friend-1';
const HOSTED_AT = '2024-06-01T00:00:00.000Z';
const JOINED_AT = '2024-06-01T00:01:00.000Z';

type Row = Record<string, unknown>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function hasResultValidator(def: unknown): def is {
  readonly storage: 'result';
  readonly result: {
    readonly '~standard': { readonly validate: (value: unknown) => unknown };
  };
} {
  if (!isRecord(def) || def['storage'] !== 'result') return false;
  const result = def['result'];
  if (!isRecord(result)) return false;
  const standard = result['~standard'];
  return isRecord(standard) && typeof standard['validate'] === 'function';
}

function isResultValue<V>(def: unknown, value: unknown): value is V {
  if (!hasResultValidator(def)) return false;
  const parsed = def.result['~standard'].validate(value);
  return (
    isRecord(parsed) &&
    !(parsed instanceof Promise) &&
    parsed['issues'] === undefined
  );
}

function resultWatch<V>(
  def: unknown,
  hydrated: () => boolean,
  onlineSpaceIds: readonly string[],
  listeners: Set<() => void>
) {
  return {
    getSnapshot: () => {
      if (!hydrated()) return { availability: 'reading' as const };
      const value: unknown = { spaceIds: [...onlineSpaceIds] };
      if (!isResultValue<V>(def, value))
        return { availability: 'denied' as const };
      return {
        availability: 'available' as const,
        value,
        freshness: {
          validatedAtMs: 1,
          ageMs: 0,
          sourceAsOfMs: null,
          status: 'fresh' as const,
        },
        sync: { kind: 'synced' as const },
        pendingWrites: 0,
      };
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

function onlineHostsQuery(
  hydrated: () => boolean,
  onlineSpaceIds: readonly string[],
  listeners: Set<() => void>
): SyncEngine['openQuery'] {
  return (def) => resultWatch(def, hydrated, onlineSpaceIds, listeners);
}

function localDatabase(
  rows: readonly Row[],
  onlineSpaceIds: readonly string[] = [SPACE]
) {
  let hydrated = false;
  const listeners = new Set<() => void>();
  const queryListeners = new Set<() => void>();
  const engine = syncEngineDouble({
    watch: watchRows(() => ({
      rows: () => (hydrated ? rows : []),
      hydrated: () => hydrated,
      subscribe: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    })),
    openQuery: onlineHostsQuery(() => hydrated, onlineSpaceIds, queryListeners),
    status: {
      getSnapshot: () => ({
        ...INITIAL_SYNC_STATUS,
        hasEverSynced: true,
        online: true,
      }),
      subscribe: () => () => undefined,
    },
  });
  return {
    engine,
    answer: (): void => {
      hydrated = true;
      for (const listener of listeners) listener();
      for (const listener of queryListeners) listener();
      flush();
    },
  };
}

function mount(
  rows: readonly Row[],
  probe: () => JSX.Element,
  onlineSpaceIds: readonly string[] = [SPACE]
) {
  const db = localDatabase(rows, onlineSpaceIds);
  renderWithI18n(() => (
    <SyncEngineProvider value={db.engine}>
      <ModerationProvider rules={shippedModerationRules()}>
        {probe()}
      </ModerationProvider>
    </SyncEngineProvider>
  ));
  return db;
}

function Reading(props: {
  readonly loading: boolean;
  readonly value: unknown;
}): JSX.Element {
  return (
    <>
      <Observation testId="loading">{String(props.loading)}</Observation>
      <Observation testId="value">{JSON.stringify(props.value)}</Observation>
    </>
  );
}

function text(id: string): string {
  return screen.getByTestId(id).textContent ?? '';
}

type Case = {
  readonly name: string;
  readonly rows: readonly Row[];
  readonly settled: unknown;
  readonly probe: () => JSX.Element;
};

function ColumnProbe(): JSX.Element {
  const column = useSpaceTitle(SPACE);
  return (
    <Reading loading={column.isLoading()} value={storedText(column.value())} />
  );
}

function HostUsernameProbe(): JSX.Element {
  const host = useSpaceHostUsername(SPACE);
  return (
    <Reading loading={host.isLoading()} value={storedText(host.username())} />
  );
}

function FriendLiveSpaceProbe(): JSX.Element {
  const friend = useFriendLiveSpace(FRIEND);
  return <Reading loading={friend.isLoading()} value={friend.live()} />;
}

function LiveTitlesProbe(): JSX.Element {
  const live = useLiveSpaceTitles();
  return <Reading loading={live.isLoading()} value={[...live.titles()]} />;
}

function LiveSpacesProbe(): JSX.Element {
  const live = useLiveSpacesByPerson();
  return <Reading loading={live.isLoading()} value={[...live.byPerson()]} />;
}

function HasSpaceUserProbe(): JSX.Element {
  const read = useHasSpaceUserLocal(SPACE, FRIEND);
  return <Reading loading={read.isLoading()} value={read.has()} />;
}

function FriendOfHostProbe(): JSX.Element {
  const read = useIsFriendOfHostLocal(HOST, null, FRIEND);
  return <Reading loading={read.isLoading()} value={read.isFriend()} />;
}

const CASES: readonly Case[] = [
  {
    name: 'a space column',
    rows: [{ id: SPACE, title: 'Friday' }],
    settled: 'Friday',
    probe: ColumnProbe,
  },
  {
    name: 'a space host username',
    rows: [{ username: 'ada' }],
    settled: 'ada',
    probe: HostUsernameProbe,
  },
  {
    name: 'a friend live space',
    rows: [{ id: SPACE, host_account_id: FRIEND, host_member_id: null }],
    settled: { spaceId: SPACE, hosting: true },
    probe: FriendLiveSpaceProbe,
  },
  {
    name: 'the live space titles',
    rows: [{ id: SPACE, title: 'Friday' }],
    settled: [[SPACE, 'Friday']],
    probe: LiveTitlesProbe,
  },
  {
    name: 'the live spaces by person',
    rows: [
      {
        id: SPACE,
        host_account_id: HOST,
        host_member_id: null,
        created_at: HOSTED_AT,
        space_id: SPACE,
        user_id: HOST,
      },
      {
        id: SPACE,
        host_account_id: HOST,
        host_member_id: null,
        created_at: JOINED_AT,
        space_id: SPACE,
        user_id: FRIEND,
      },
    ],
    settled: [
      [HOST, { spaceId: SPACE, hosting: true, since: HOSTED_AT }],
      [FRIEND, { spaceId: SPACE, hosting: false, since: JOINED_AT }],
    ],
    probe: LiveSpacesProbe,
  },
  {
    name: 'a space membership',
    rows: [{ id: `${SPACE}:${FRIEND}` }],
    settled: true,
    probe: HasSpaceUserProbe,
  },
  {
    name: 'a friendship with the host',
    rows: [{ id: 'friendship' }],
    settled: true,
    probe: FriendOfHostProbe,
  },
];

describe('space reads before the local database answers', () => {
  for (const spec of CASES) {
    test(`${spec.name} reports loading, then its answer`, () => {
      const db = mount(spec.rows, spec.probe);
      expect(text('loading')).toBe('true');
      db.answer();
      expect(text('loading')).toBe('false');
      expect(text('value')).toBe(JSON.stringify(spec.settled));
    });
  }

  test('an unanswered column is unknown, and an answered empty one is a settled none', () => {
    const db = mount([], ColumnProbe);
    expect(text('loading')).toBe('true');
    expect(text('value')).toBe('null');
    db.answer();
    expect(text('loading')).toBe('false');
    expect(text('value')).toBe('null');
  });
});

describe('a friend row trailing control', () => {
  test('shows no default until the local database has answered', () => {
    const time = createHarnessClock();
    const db = mount([], () => (
      <ClockProvider clock={time.clock} timers={time.timers}>
        <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
          <FriendLiveSpaceJoin
            hostAccountId={FRIEND}
            fallback={<Observation testId="chevron" />}
          />
        </TaskContext>
      </ClockProvider>
    ));
    expect(screen.queryByTestId('chevron')).toBeNull();
    db.answer();
    expect(screen.queryByTestId('chevron')).not.toBeNull();
  });

  test('does not advertise a friend space when its host is offline', () => {
    const time = createHarnessClock();
    const db = mount(
      [{ id: SPACE, host_account_id: FRIEND, host_member_id: null }],
      () => (
        <ClockProvider clock={time.clock} timers={time.timers}>
          <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
            <FriendLiveSpaceJoin
              hostAccountId={FRIEND}
              fallback={<Observation testId="chevron" />}
            />
          </TaskContext>
        </ClockProvider>
      ),
      []
    );
    db.answer();
    expect(screen.queryByTestId('chevron')).not.toBeNull();
    expect(screen.queryByText('Join')).toBeNull();
  });
});

describe('host offline filtering on friend space reads', () => {
  test('picks an older online space when the newest space has an offline host', () => {
    const db = mount(
      [
        { id: 'space-offline', host_account_id: FRIEND, host_member_id: null },
        { id: 'space-online', host_account_id: FRIEND, host_member_id: null },
      ],
      FriendLiveSpaceProbe,
      ['space-online']
    );
    db.answer();
    expect(text('loading')).toBe('false');
    expect(text('value')).toBe(
      JSON.stringify({ spaceId: 'space-online', hosting: true })
    );
  });

  test('hides live spaces by person when their host is offline', () => {
    const db = mount(
      [
        {
          id: SPACE,
          host_account_id: HOST,
          host_member_id: null,
          space_id: SPACE,
          user_id: FRIEND,
        },
      ],
      LiveSpacesProbe,
      []
    );
    db.answer();
    expect(text('loading')).toBe('false');
    expect(text('value')).toBe('[]');
  });
});
