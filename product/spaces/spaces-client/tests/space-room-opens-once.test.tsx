import { afterEach, expect, test } from 'bun:test';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-snapshots-client/sync-status';
import { SpaceOpenRoomsProvider } from '@product/spaces-client/space-open-rooms-context';
import { useSpaceOpenRoomEntry } from '@product/spaces-client/space-open-rooms-store';
import { isPresentSpaceClient } from '@product/spaces-device-shared/space-presence-client-id';
import { cleanup, render, waitFor } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createEffect, flush } from 'solid-js';
import { OpenRoomsProviders, SPACE_ID, USER_ID } from './open-rooms-providers';
import {
  settledQuerySubscription,
  syncEngineDouble,
  watchRows,
} from './sync-engine-double';

afterEach(cleanup);

type Read = 'the space' | 'the role' | 'the join';
const OPEN_SESSIONS = [{ space_id: SPACE_ID }];
const NO_JOIN: readonly never[] = [];
const SOMEBODY_ELSE = '44444444-4444-4444-8444-444444444444';

const spaceHostedBy = (
  host: string,
  joins: readonly { readonly status: 'pending' | 'confirmed' }[]
) => [
  {
    id: SPACE_ID,
    title: 'A space',
    host_id: host,
    host_account_id: host,
    host_member_id: host,
    created_at: '2026-12-30T00:00:00.000Z',
    stopped_at: null,
    deleted_at: null,
    visibility: 'private',
    is_open: joins.some(({ status }) => status === 'pending') ? 0 : 1,
    is_member: 1,
  },
];

const join = (status: 'pending' | 'confirmed') => [
  {
    mutationId: 'join-1',
    status,
    rejectionId: null,
    code: null,
    message: null,
  },
];

function deviceStillReading(host = USER_ID) {
  let joined: readonly ReturnType<typeof join>[number][] = NO_JOIN;
  let space = spaceHostedBy(host, joined);
  const finished = new Set<Read>();
  const asked = new Set<Read>();
  const listeners = new Set<() => void>();
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };
  const spaceRow = (read: Read) => {
    asked.add(read);
    return {
      rows: () => (finished.has(read) ? space : []),
      hydrated: () => finished.has(read),
      subscribe,
    };
  };
  const engine = syncEngineDouble({
    watch: watchRows(({ sql }) => {
      if (sql.includes('LEFT JOIN spaces_open_sessions'))
        return spaceRow('the role');
      if (sql.includes('FROM spaces_open_sessions'))
        return { rows: () => OPEN_SESSIONS, hydrated: () => true, subscribe };
      return spaceRow('the space');
    }),
    mutationFeedback: () => ({
      getSnapshot: () => joined,
      getHydrated: () => finished.has('the join'),
      subscribe,
    }),
    subscribeQuery: settledQuerySubscription,
    status: {
      getSnapshot: () => ({ ...INITIAL_SYNC_STATUS, online: true }),
      subscribe: () => () => undefined,
    },
  });
  const tellListeners = () => {
    for (const listener of [...listeners]) listener();
    flush();
  };
  return {
    engine,
    asked,
    finish: (read: Read) => {
      finished.add(read);
      tellListeners();
    },
    answerJoin: (status: 'pending' | 'confirmed') => {
      joined = join(status);
      space = spaceHostedBy(host, joined);
      tellListeners();
    },
  };
}

async function timePasses(): Promise<void> {
  for (let turn = 0; turn < 20; turn += 1) {
    await new Promise((done) => setImmediate(done));
    flush();
  }
}

function openSpaceOn(device: ReturnType<typeof deviceStillReading>) {
  const openedAs: string[] = [];
  const taking: boolean[] = [];

  function RoomProbe(): JSX.Element {
    const entry = useSpaceOpenRoomEntry(() => SPACE_ID);
    createEffect(entry, (current) => {
      if (current !== null) taking.push(current.admitted);
    });
    return null;
  }

  render(() => (
    <OpenRoomsProviders
      engine={device.engine}
      createId={() => 'client-id-1'}
      onTransport={(clientId) =>
        openedAs.push(isPresentSpaceClient(clientId) ? 'host' : 'onlooker')
      }
    >
      <SpaceOpenRoomsProvider>
        <RoomProbe />
      </SpaceOpenRoomsProvider>
    </OpenRoomsProviders>
  ));
  return { openedAs, taking };
}

test.each<[Read, Read, Read]>([
  ['the space', 'the role', 'the join'],
  ['the space', 'the join', 'the role'],
  ['the role', 'the space', 'the join'],
  ['the role', 'the join', 'the space'],
  ['the join', 'the space', 'the role'],
  ['the join', 'the role', 'the space'],
])(
  'a hosted space opens its room once, as its host, when a device reads %s, then %s, then %s',
  async (first, second, third) => {
    // regression: hosted-space-room-opened-as-an-onlooker-first
    const device = deviceStillReading();
    const { openedAs, taking } = openSpaceOn(device);
    await waitFor(() => expect(device.asked).toContain('the space'));
    await timePasses();
    expect(openedAs).toEqual([]);
    for (const read of [first, second, third]) {
      device.finish(read);
      await timePasses();
    }
    expect(openedAs).toEqual(['host']);
    expect(taking).toEqual([true]);
  }
);

test('somebody waiting to be let in looks on, and takes part once they are in', async () => {
  const device = deviceStillReading(SOMEBODY_ELSE);
  device.answerJoin('pending');
  const { openedAs, taking } = openSpaceOn(device);
  await waitFor(() => expect(device.asked).toContain('the space'));
  for (const read of ['the join', 'the space', 'the role'] as const) {
    device.finish(read);
    await timePasses();
  }
  expect(openedAs).toEqual(['onlooker']);
  expect(taking).toEqual([false]);
  device.answerJoin('confirmed');
  await timePasses();
  expect(taking.at(-1)).toBe(true);
});
