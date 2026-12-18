import { expect, test } from 'bun:test';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { createBunRoomHost } from '@pkgs/room-adapter-bun-server-ts/bun-room-host';
import {
  AddOne,
  gameRoomModule,
  readTally,
} from '@pkgs/room-root-harness-ts/game-room';
import { readAcceptedState, readRoomState } from './wire-json';

type TestHost = ReturnType<typeof createBunRoomHost>;
type HostOptions = Parameters<typeof createBunRoomHost>[0];
type ServiceCall = (input: object) => Promise<Response>;

function startTestHost(
  options?: Pick<HostOptions, 'modules' | 'readRemoteRoom'>
): { host: TestHost; wakes: Promise<void>[] } {
  const { clock, timers } = createHarnessClock();
  let id = 0;
  const wakes: Promise<void>[] = [];
  const host = createBunRoomHost({
    modules: [gameRoomModule],
    ...options,
    clock,
    timers,
    createId: () => `connection-${++id}`,
    enqueueWake: (_topic, work) => {
      wakes.push(work());
    },
  });
  return { host, wakes };
}

function serviceCall(host: TestHost, topic: string): ServiceCall {
  return (input) =>
    host.service(
      topic,
      gameRoomModule.name,
      new Request('https://room-service/room-service', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      })
    );
}

async function openAliceSocket(
  host: TestHost,
  frames: string[],
  onClose: () => void
): Promise<void> {
  const connection = host.accept({
    topic: 'space:literal',
    moduleName: gameRoomModule.name,
    actorId: 'alice',
    clientId: 'phone',
  });
  expect(connection).not.toBeNull();
  if (connection === null) throw new Error('missing connection');
  await host.open(connection, (frame) => frames.push(frame), onClose);
}

test('live matches read committed space ownership locally or through the remote owner', async () => {
  const calls: string[] = [];
  const remote = {};
  let lookup: HostOptions['readRemoteRoom'];
  const { host } = startTestHost({
    modules: [
      {
        ...gameRoomModule,
        live: {
          start(ports) {
            lookup = ports.readRoom;
            return {
              stateChanged() {},
              dispose() {},
              receiveSignal: () => null,
            };
          },
        },
      },
    ],
    readRemoteRoom: async (topic) => {
      calls.push(topic);
      if (topic === 'remote:closed') throw new Error('unavailable');
      return remote;
    },
  });
  try {
    const local = gameRoomModule.name + ':here';
    const response = await serviceCall(host, local)({ operation: 'read' });
    const state = await readRoomState(response, 'Local room unavailable');
    if (!lookup) throw new Error('missing room reader');
    expect(await lookup(local)).toEqual(state);
    expect(await lookup('remote:other')).toBe(remote);
    await expect(lookup('remote:closed')).rejects.toThrow('unavailable');
    expect(calls).toEqual(['remote:other', 'remote:closed']);
  } finally {
    host.dispose();
  }
});

async function sendAddOneTwice(call: ServiceCall): Promise<void> {
  const input = {
    operation: 'send',
    commandId: 'space-membership:f68cf97c-c006-4e9f-84ee-0fa7698180ea',
    payload: AddOne({}),
  };
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await call(input);
    expect(response.status).toBe(200);
    const state = await readAcceptedState(
      response,
      'The private room command was refused'
    );
    expect(readTally(state)).toBe(1);
  }
}

async function eraseAlice(call: ServiceCall): Promise<void> {
  expect(
    (
      await call({
        operation: 'erase',
        identity: 'alice',
        replacement: 'removed-alice',
      })
    ).status
  ).toBe(204);
}

test('private service commands use the same authoritative room as sockets and deduplicate delivery', async () => {
  const { host, wakes } = startTestHost();
  try {
    const call = serviceCall(host, 'space:literal');
    const frames: string[] = [];
    let closed = false;
    await openAliceSocket(host, frames, () => {
      closed = true;
    });
    await sendAddOneTwice(call);
    const state = await readRoomState(
      await call({ operation: 'read' }),
      'room state'
    );
    expect(readTally(state)).toBe(1);
    expect(frames.some((frame) => frame.includes('tally-changed'))).toBe(true);
    expect(
      (await call({ operation: 'disconnect', identity: 'alice' })).status
    ).toBe(204);
    expect(closed).toBe(true);
    await eraseAlice(call);
  } finally {
    await Promise.all(wakes);
    host.dispose();
  }
});

// regression: space-departure-called-its-room-twice
test('one send applies a command and then disconnects who left', async () => {
  const { host, wakes } = startTestHost();
  try {
    let closed = false;
    const frames: string[] = [];
    await openAliceSocket(host, frames, () => {
      closed = true;
    });
    const response = await serviceCall(
      host,
      'space:literal'
    )({
      operation: 'send',
      commandId: 'space-membership:4c0c8f0e-8d0a-4f55-9a53-2f3f3c1c9a10',
      payload: AddOne({}),
      disconnect: 'alice',
    });
    const body: unknown = await response.clone().json();
    expect(body).toMatchObject({ ok: true, disconnected: true });
    expect(
      readTally(await readAcceptedState(response, 'command was refused'))
    ).toBe(1);
    expect(frames.some((frame) => frame.includes('tally-changed'))).toBe(true);
    expect(closed).toBe(true);
  } finally {
    await Promise.all(wakes);
    host.dispose();
  }
});
