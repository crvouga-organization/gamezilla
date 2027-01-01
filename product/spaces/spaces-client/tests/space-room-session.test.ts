import { expect, spyOn, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import { RoomCacheInvalidated } from '@platform/room-shared/cache-invalidation';
import type { ClientTransport } from '@platform/room-shared/transport';
import { assertRoomModuleName } from '@platform/room-shared/types';
import { ROOM_WIRE_KIND, WIRE_VERSION } from '@platform/room-shared/wire';
import { SpaceRoomFactory } from '@product/spaces-client/create-space-room';
import { createSpaceRoomSession } from '@product/spaces-client/space-room-session';
import { spaceStageLoading } from '@product/spaces-client/space-stage-loading';
import type { SpaceRoomConnectionBootstrap } from '@product/spaces-device-shared/space-room-connection-bootstrap';
import {
  GameSelected,
  GamesRoomAttr,
  SelectGame,
} from '@product/spaces-shared/games';
import { SpaceDeviceCommand } from '@product/spaces-shared/space-device-control';
import { createSpaceModule } from '@product/spaces-shared/space-module';
import { MarkQuiet } from '@product/spaces-shared/space-quiet';
import { waitFor } from '@solidjs/testing-library';
import { createRoot, createSignal, flush } from 'solid-js';
import { openSpaceRoom } from './open-space-room';

function transportDouble() {
  const readers = new Set<(frame: unknown) => void>();
  const closers = new Set<() => void>();
  const sent: unknown[] = [];
  const transport: ClientTransport = {
    isConnected: true,
    connect: () => {},
    subscribe(reader) {
      readers.add(reader);
      return () => readers.delete(reader);
    },
    onHandlers(handlers) {
      handlers.onOpen?.();
      const close = () => handlers.onClose?.();
      closers.add(close);
      return () => closers.delete(close);
    },
    sendJson: (frame) => {
      sent.push(frame);
    },
    destroy: () => readers.clear(),
  };
  return {
    transport,
    sent,
    deliver(frame: unknown) {
      for (const read of readers) read(frame);
    },
    drop() {
      for (const close of closers) close();
    },
  };
}

const session: SpaceRoomConnectionBootstrap = {
  spaceId: 'friday',
  myId: 'host',
  installId: 'phone',
  clientId: 'tab',
  hostsSpace: true,
};

const atOnce = () => Promise.resolve();

const logger = {
  error(message: string) {
    throw new Error(message);
  },
};

const gameEntry = (seq: number, game: string | null) => ({
  seq,
  event: GameSelected({ game }),
});

function welcome(
  fromSeq: number,
  lastSeq: number,
  entries: ReturnType<typeof gameEntry>[]
) {
  return {
    v: WIRE_VERSION,
    kind: ROOM_WIRE_KIND.welcome,
    fromSeq,
    lastSeq,
    entries,
  };
}

function stage(room: Awaited<ReturnType<typeof openSpaceRoom>>) {
  const state = room.state.read();
  return spaceStageLoading({
    live: true,
    online: true,
    roomHydrated: true,
    roomCurrent: true,
    startedHere: false,
    browseReady: true,
    hasSyncedState: room.status.read().hasSyncedState,
  })
    ? 'loading'
    : (GamesRoomAttr.selected.from(state) ?? 'picker');
}

function openFromLobby() {
  const lobby = transportDouble();
  const detail = transportDouble();
  const [clientId, setClientId] = createSignal('away:tab');
  let opens = 0;
  const { connection, dispose } = createRoot((dispose) => ({
    dispose,
    connection: createSpaceRoomSession({
      session: () => session,
      clientId,
      beforeShowing: atOnce,
      transportFor: (_session, id) =>
        id === 'tab' ? detail.transport : lobby.transport,
      open: (identity, transport) => {
        opens++;
        return openSpaceRoom(identity.spaceId, {}, transport);
      },
      timers: createHarnessClock().timers,
      logger,
    }),
  }));
  return {
    lobby,
    detail,
    connection,
    dispose,
    opens: () => opens,
    view: () => {
      setClientId('tab');
      flush();
    },
    room: async () => {
      await waitFor(() => expect(connection.room()).not.toBeNull());
      const room = connection.room();
      if (!room) throw new Error('missing room');
      return room;
    },
  };
}

test('opening a space whose lobby connection is live shows its room at once while it catches up', async () => {
  const open = openFromLobby();
  try {
    const room = await open.room();
    open.lobby.deliver(welcome(0, 1, [gameEntry(1, null)]));
    expect(stage(room)).toBe('picker');

    open.view();
    expect(open.opens()).toBe(1);
    expect(open.connection.room()).toBe(room);
    expect(open.connection.connectedClientId()).toBe('tab');
    expect(open.detail.sent).toContainEqual({
      v: WIRE_VERSION,
      kind: ROOM_WIRE_KIND.sync,
      fromSeq: 1,
      keepsEntries: true,
      entryLimit: 120,
    });
    expect(stage(room)).toBe('picker');
    open.detail.deliver(welcome(1, 2, [gameEntry(2, 'example-puzzle')]));
    expect(stage(room)).toBe('example-puzzle');

    open.detail.deliver({
      v: WIRE_VERSION,
      kind: ROOM_WIRE_KIND.committed,
      entries: [{ seq: 3, event: RoomCacheInvalidated({}) }],
    });
    expect(stage(room)).toBe('loading');
    open.detail.deliver(welcome(0, 0, []));
    expect(stage(room)).toBe('picker');
  } finally {
    open.dispose();
  }
});

test('opening a space whose lobby connection dropped waits until the room answers again', async () => {
  const open = openFromLobby();
  try {
    const room = await open.room();
    open.lobby.deliver(welcome(0, 1, [gameEntry(1, null)]));
    open.lobby.drop();

    open.view();
    expect(stage(room)).toBe('loading');
    open.detail.deliver(welcome(1, 3, [gameEntry(2, null)]));
    expect(stage(room)).toBe('loading');
    open.detail.deliver(welcome(2, 3, [gameEntry(3, 'example-puzzle')]));
    expect(stage(room)).toBe('example-puzzle');
  } finally {
    open.dispose();
  }
});

const WAITING = {
  'a game chosen': [
    SpaceDeviceCommand({
      clientId: 'tab',
      token: 'initial:tab',
      command: SelectGame({ game: null }),
    }),
  ],
  'only an idle mark': [MarkQuiet({ clientId: 'tab', quiet: false })],
  nothing: [],
};

function openHostedRoom(
  { spaceId, myId, clientId, hostsSpace }: SpaceRoomConnectionBootstrap,
  transport: ClientTransport
) {
  const time = createHarnessClock();
  let ids = 0;
  const factory = new SpaceRoomFactory(
    time.clock,
    time.timers,
    () => `command-${String(++ids)}`
  );
  return factory.create({
    spaceId,
    myId,
    hostsSpace,
    transport,
    clientId: () => clientId,
    kv: new KvImplInMemory(),
    module: createSpaceModule(assertRoomModuleName('space'), [], {
      now: time.clock.now,
      random: () => 0,
      authority: false,
    }),
  });
}

async function openWithWork(place: string, work: keyof typeof WAITING) {
  const [clientId, setClientId] = createSignal(place);
  const names: string[] = [];
  const links: ReturnType<typeof transportDouble>[] = [];
  const { connection, dispose } = createRoot((dispose) => ({
    dispose,
    connection: createSpaceRoomSession({
      session: () => session,
      clientId,
      beforeShowing: atOnce,
      transportFor: (_session, name) => {
        const link = transportDouble();
        names.push(name);
        links.push(link);
        return link.transport;
      },
      open: async (identity, transport) => {
        const room = await openHostedRoom(identity, transport);
        for (const command of WAITING[work]) room.command(command);
        return room;
      },
      logger,
      timers: createHarnessClock().timers,
    }),
  }));
  await waitFor(() => expect(connection.room()).not.toBeNull());
  flush();
  return {
    connection,
    names,
    go: (name: string) => {
      setClientId(name);
      flush();
    },
    settle: () => {
      const link = links.at(-1);
      link?.deliver(welcome(0, 0, []));
      for (const commandId of connection.room()?.diagnostics.pendingIds() ?? [])
        link?.deliver({
          v: WIRE_VERSION,
          kind: ROOM_WIRE_KIND.rejected,
          commandId,
          error: { type: 'room.error/conflict', reason: 'known already' },
        });
      flush();
    },
    [Symbol.dispose]: dispose,
  };
}

test('a device that leaves counts as inside until the room has answered all it did there', async () => {
  using open = await openWithWork('tab', 'a game chosen');
  const room = open.connection.room();
  open.go('away:tab');
  expect(open.connection.connectedClientId()).toBe('tab');
  expect(room !== null && open.connection.roomIsCurrent(room)).toBe(true);
  open.settle();
  expect(open.names).toEqual(['tab', 'away:tab']);
  expect(open.connection.connectedClientId()).toBe('away:tab');
  for (const command of WAITING['a game chosen']) room?.command(command);
  expect(room !== null && open.connection.roomIsCurrent(room)).toBe(true);
});

test('what was done inside before the app closed is handed over from inside', async () => {
  using open = await openWithWork('away:tab', 'a game chosen');
  expect(open.names).toEqual(['away:tab', 'tab']);
  open.settle();
  expect(open.names).toEqual(['away:tab', 'tab', 'away:tab']);
});

test('a device that comes back before the room has answered stays inside', async () => {
  using open = await openWithWork('tab', 'a game chosen');
  open.go('away:tab');
  open.go('tab');
  open.settle();
  expect(open.names).toEqual(['tab']);
});

for (const work of ['nothing', 'only an idle mark'] as const)
  test(`a device that leaves ${work} behind is away at once`, async () => {
    using open = await openWithWork('tab', work);
    open.go('away:tab');
    expect(open.names).toEqual(['tab', 'away:tab']);
  });

test('an idle mark left when the app closed does not bring a device inside', async () => {
  using open = await openWithWork('away:tab', 'only an idle mark');
  expect(open.names).toEqual(['away:tab']);
});

test('a command sent while leaving with unconfirmed work uses the active viewing clientId', async () => {
  const [clientId, setClientId] = createSignal('tab');
  const errors: unknown[] = [];
  const time = createHarnessClock();
  let ids = 0;
  const factory = new SpaceRoomFactory(
    time.clock,
    time.timers,
    () => `command-${String(++ids)}`
  );
  const { connection, dispose } = createRoot((dispose) => ({
    dispose,
    connection: createSpaceRoomSession({
      session: () => session,
      clientId,
      beforeShowing: atOnce,
      transportFor: () => transportDouble().transport,
      open: (identity, transport, activeClientId) =>
        factory.create({
          spaceId: identity.spaceId,
          myId: identity.myId,
          hostsSpace: identity.hostsSpace,
          transport,
          clientId: activeClientId,
          kv: new KvImplInMemory(),
          onError: (err) => errors.push(err),
          module: createSpaceModule(assertRoomModuleName('space'), [], {
            now: time.clock.now,
            random: () => 0,
            authority: false,
          }),
        }),
      timers: time.timers,
      logger,
    }),
  }));
  try {
    await waitFor(() => expect(connection.room()).not.toBeNull());
    const room = connection.room();
    expect(room).not.toBeNull();
    room?.command(SelectGame({ game: 'board-game' }));
    setClientId('away:tab');
    flush();
    expect(connection.connectedClientId()).toBe('tab');
    room?.command(SelectGame({ game: null }));
    expect(errors).toEqual([]);
    expect(
      room !== null && GamesRoomAttr.selected.from(room.state.read())
    ).toBe(null);
  } finally {
    dispose();
  }
});

test('a room that finishes opening after switching spaces cannot replace the current room', async () => {
  const [identity, setIdentity] = createSignal(session);
  const delayed = Promise.withResolvers<void>();
  const late = await openSpaceRoom('friday');
  const destroyed = spyOn(late, 'close');
  const next = await openSpaceRoom('saturday');
  const { connection, dispose } = createRoot((dispose) => ({
    dispose,
    connection: createSpaceRoomSession({
      session: identity,
      clientId: () => 'tab',
      beforeShowing: atOnce,
      transportFor: () => transportDouble().transport,
      open: async (space) => {
        if (space.spaceId === 'saturday') return next;
        await delayed.promise;
        return late;
      },
      timers: createHarnessClock().timers,
      logger,
    }),
  }));
  try {
    flush();
    setIdentity({ ...session, spaceId: 'saturday' });
    flush();
    await waitFor(() => expect(connection.room()).toBe(next));
    delayed.resolve();
    await waitFor(() => expect(destroyed).toHaveBeenCalledTimes(1));
    expect(connection.room()).toBe(next);
    expect(connection.roomIsCurrent(late)).toBe(false);
    expect(connection.roomIsCurrent(next)).toBe(true);
  } finally {
    dispose();
  }
});

// regression: space-opens-and-draws-in-one-frame
test.each(['stays', 'leaves'])(
  'an opened room waits for the next paint before it is shown to somebody who %s',
  async (what) => {
    const painted = Promise.withResolvers<void>();
    const waited = Promise.withResolvers<void>();
    const room = await openSpaceRoom('friday');
    const closed = spyOn(room, 'close');
    const { connection, dispose } = createRoot((dispose) => ({
      dispose,
      connection: createSpaceRoomSession({
        session: () => session,
        clientId: () => 'tab',
        beforeShowing: () => {
          waited.resolve();
          return painted.promise;
        },
        transportFor: () => transportDouble().transport,
        open: async () => room,
        timers: createHarnessClock().timers,
        logger,
      }),
    }));
    flush();
    await waited.promise;
    expect(connection.room()).toBeNull();
    if (what === 'leaves') dispose();
    painted.resolve();
    if (what === 'stays') {
      await waitFor(() => expect(connection.room()).toBe(room));
      expect(closed).not.toHaveBeenCalled();
      dispose();
    }
    await waitFor(() => expect(closed).toHaveBeenCalledTimes(1));
  }
);

// regression: a-space-that-did-not-open-stayed-closed
test('a space that could not be opened is opened again, over a new connection', async () => {
  const { clock, timers } = createHarnessClock();
  const { promise: noticed, resolve: notice } = Promise.withResolvers<void>();
  const connections: string[] = [];
  let tries = 0;
  const { connection, dispose } = createRoot((dispose) => ({
    dispose,
    connection: createSpaceRoomSession({
      session: () => session,
      clientId: () => 'tab',
      beforeShowing: atOnce,
      transportFor: () => {
        const nth = String(connections.length);
        connections.push('open');
        const { transport } = transportDouble();
        return {
          ...transport,
          destroy: () => {
            connections[Number(nth)] = 'closed';
          },
        };
      },
      open: async (identity, transport) => {
        tries += 1;
        if (tries === 1) throw new Error('the database is busy');
        return openSpaceRoom(identity.spaceId, {}, transport);
      },
      timers,
      logger: { error: () => notice() },
    }),
  }));
  try {
    flush();
    await noticed;
    expect(connection.room()).toBeNull();
    clock.advance(999);
    expect(tries).toBe(1);
    clock.advance(1);
    await waitFor(() => expect(connection.room()).not.toBeNull());
    expect(tries).toBe(2);
    expect(connections).toEqual(['closed', 'open']);
  } finally {
    dispose();
  }
});
