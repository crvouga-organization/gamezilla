import { afterEach, expect, test } from 'bun:test';
import { asKeyword } from '@platform/keyword-shared/keyword';
import type { RoomState } from '@platform/room-shared/types';
import {
  type SpaceOpenRoomEntry,
  SpaceOpenRoomsStoreProvider,
  useOpenSpaceWhere,
  useSpaceOpenRoomsRegistry,
} from '@product/spaces-client/space-open-rooms-store';
import { cleanup, render } from '@solidjs/testing-library';
import { createEffect, flush } from 'solid-js';
import { openSpaceRoom } from './open-space-room';

afterEach(cleanup);

const PLAYING = asKeyword('test/playing');

function isPlaying(state: RoomState): boolean {
  return state[PLAYING] === true;
}

async function spaceRoom(spaceId: string, first: boolean) {
  let state: RoomState = { [PLAYING]: first };
  const listeners = new Set<() => void>();
  const opened = await openSpaceRoom(spaceId);
  const room = Object.assign(opened, {
    state: {
      read: () => state,
      watch: (listener: () => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
  });
  return {
    entry: (admitted: boolean): SpaceOpenRoomEntry => ({
      admitted,
      room,
      clientId: spaceId,
      isCurrent: () => true,
    }),
    listeners,
    become: (next: boolean): void => {
      state = { [PLAYING]: next };
      for (const listener of listeners) listener();
      flush();
    },
  };
}

function openApp() {
  let found: string | null = 'not read';
  let register: ReturnType<typeof useSpaceOpenRoomsRegistry> = () => undefined;
  function Probe() {
    register = useSpaceOpenRoomsRegistry();
    createEffect(useOpenSpaceWhere(isPlaying), (spaceId) => {
      found = spaceId;
    });
    return null;
  }
  render(() => (
    <SpaceOpenRoomsStoreProvider>
      <Probe />
    </SpaceOpenRoomsStoreProvider>
  ));
  flush();
  return {
    found: () => found,
    open: (spaceId: string, entry: SpaceOpenRoomEntry | null): void => {
      register(spaceId, entry);
      flush();
    },
  };
}

test('an open space is found once it comes to hold, and lost once it no longer does', async () => {
  const app = openApp();
  expect(app.found()).toBeNull();
  const quiet = await spaceRoom('quiet', false);
  const busy = await spaceRoom('busy', false);
  app.open('quiet', quiet.entry(true));
  app.open('busy', busy.entry(true));
  expect(app.found()).toBeNull();
  busy.become(true);
  expect(app.found()).toBe('busy');
  busy.become(false);
  expect(app.found()).toBeNull();
});

test('a space somebody only looks at is not one of theirs', async () => {
  const app = openApp();
  const { entry } = await spaceRoom('seen', true);
  app.open('seen', entry(false));
  expect(app.found()).toBeNull();
  app.open('seen', entry(true));
  expect(app.found()).toBe('seen');
});

test('a space that is left is found no more, and nothing keeps watching it', async () => {
  const app = openApp();
  const left = await spaceRoom('left', true);
  app.open('left', left.entry(true));
  expect(app.found()).toBe('left');
  app.open('left', null);
  expect(app.found()).toBeNull();
  expect(left.listeners.size).toBe(0);
});
