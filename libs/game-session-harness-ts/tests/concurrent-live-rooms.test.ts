import { expect, test } from 'bun:test';
import { GameSessionsAttr } from '@libs/game-session-shared-ts/game-session-state';
import {
  RequestSimulationSnapshot,
  SimulationStateChanged,
  SubmitSimulationInput,
} from '@libs/game-simulation-shared-ts/simulation-messages';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { roomVirtual } from '@pkgs/room-root-harness-ts/boot';
import {
  createNetworkSurface,
  type NetworkSurface,
} from '../src/live-network-system';
import { decode } from '../src/network-race';
import { simulationDeviceRoom } from '../src/simulation-device-room';
import {
  assertNetworkConvergence,
  networkObservation,
} from './network-observations';

const faults = {
  latencyMeanMs: 30,
  latencyJitterMs: 20,
  dropProbability: 0.1,
  duplicateProbability: 0.6,
  reorderProbability: 1,
};

function monitorTraffic(s: NetworkSurface) {
  const encoder = new TextEncoder();
  const load = { snapshots: 0, bytes: 0, peakInFlight: 0 };
  for (const client of s.kit.clients.values()) {
    const room = present(client.room(), 'connected client');
    const stop = room.live.watch((message) => {
      if (SimulationStateChanged.is(message)) load.snapshots++;
      load.bytes += encoder.encode(JSON.stringify(message)).byteLength;
    });
    s.session.onDispose(stop);
  }
  return load;
}

function refusedInput(
  s: NetworkSurface,
  identity: 'eve' | 'alice',
  previousEpoch?: string
) {
  const room = present(s.kit.clients.get(identity)?.room(), identity);
  const device = simulationDeviceRoom(room, identity);
  const { epoch, tick } = present(
    s.snapshots.get(identity),
    'received snapshot'
  );
  if (previousEpoch !== undefined) expect(epoch).not.toBe(previousEpoch);
  const command = SubmitSimulationInput({
    version: 1,
    epoch: previousEpoch ?? epoch,
    tick: tick + 1,
    playerId: 'white',
    sequence: 9999,
    value: 99,
  });
  expect(device.live.send(command)).not.toBeNull();
}

function play(s: NetworkSurface, base: number, offset: number) {
  const white = present(s.connections.get('alice'), 'white player');
  const black = present(s.connections.get('bob'), 'black player');
  expect(white.replica.control('white', base + offset)).toBe(true);
  expect(black.replica.control('black', base + 3 + offset)).toBe(true);
}

async function playThroughPartition(s: NetworkSurface, base: number) {
  const load = monitorTraffic(s);
  refusedInput(s, 'eve');
  await s.kit.drain();
  const effects = [
    s.kit.net('eve').set({ toClient: 'hold' }),
    s.kit.net('alice').set(faults),
    s.kit.net('bob').set(faults),
  ];
  try {
    for (let frame = 0; frame < 24; frame++) {
      play(s, base, frame % 2);
      await s.kit.scheduler.runFor(50);
      load.peakInFlight = Math.max(
        load.peakInFlight,
        s.session.network.inFlight()
      );
    }
  } finally {
    for (const effect of effects) effect.restore();
  }
  await s.kit.runFor(150);
  play(s, base, 2);
  await s.kit.runFor(300);
  await s.kit.server.setAvailability(false);
  await s.kit.runFor(100);
  return load;
}

async function runRoom(index: number) {
  const session = await roomVirtual().open(516_400 + index);
  try {
    const base = index * 6;
    const s = await createNetworkSurface(session, 'race-' + String(index));
    const load = await playThroughPartition(s, base);
    const state = assertNetworkConvergence(networkObservation(s), (input) => {
      const [, side, , value] = input.split(':');
      const start = side === 'white' ? base : base + 3;
      return (
        (side === 'white' || side === 'black') &&
        Number(value) >= start &&
        Number(value) < start + 3
      );
    });
    expect(
      state.inputs.filter((value) => value.includes(':white:')).at(-1)
    ).toEndWith(':' + String(base + 2));
    expect(
      state.inputs.filter((value) => value.includes(':black:')).at(-1)
    ).toEndWith(':' + String(base + 5));
    expect(session.network.held()).toEqual([]);
    expect(session.network.inFlight()).toBe(0);
    expect(await s.kit.checkInvariants()).toBeNull();
    return { ...load, distance: state.distance, inputs: state.inputs.length };
  } finally {
    await session.dispose();
  }
}

test('concurrent live games isolate seats and recover from a spectator backlog under sustained input', async () => {
  const reports = await Promise.all(
    Array.from({ length: 16 }, (_, i) => runRoom(i))
  );
  for (const report of reports) {
    expect(report.distance).toBeGreaterThanOrEqual(1600);
    expect(report.inputs).toBeGreaterThanOrEqual(80);
    expect(report.snapshots).toBeGreaterThanOrEqual(90);
    expect(report.snapshots).toBeLessThanOrEqual(160);
    expect(report.bytes).toBeLessThanOrEqual(300 * 1024);
    expect(report.peakInFlight).toBeGreaterThan(0);
    expect(report.peakInFlight).toBeLessThanOrEqual(32);
  }
}, 30_000);

test('authority restart preserves committed gameplay and fences controls from the old epoch', async () => {
  const session = await roomVirtual().open(154_018);
  try {
    const s = await createNetworkSurface(session, 'restart');
    play(s, 0, 1);
    await s.kit.runFor(450);
    const oldEpoch = present(
      s.snapshots.get('alice'),
      'pre-crash snapshot'
    ).epoch;
    await s.kit.serverCrash();
    const before = present(
      GameSessionsAttr.from(await s.kit.serverSnapshot()).current,
      'stored game'
    );
    const prior = present(decode(before.fen), 'stored race');
    expect(prior.inputs.length).toBeGreaterThan(0);
    await s.kit.serverRestart();
    await s.kit.server.setAvailability(true);
    await s.kit.runFor(100);
    refusedInput(s, 'alice', oldEpoch);
    play(s, 6, 1);
    await s.kit.runFor(350);
    await s.kit.server.setAvailability(false);
    await s.kit.runFor(100);
    const recovered = networkObservation(s);
    const position = present(recovered.authority, 'recovered race');
    const state = present(decode(position), 'valid race');
    expect(recovered.errors).toEqual([]);
    expect(recovered.positions).toEqual([position, position, position]);
    expect(state.inputs.slice(0, prior.inputs.length)).toEqual([
      ...prior.inputs,
    ]);
    expect(state.distance).toBeGreaterThan(prior.distance);
    expect(state.inputs.some((input) => input.endsWith(':99'))).toBe(false);
    expect(state.inputs.some((input) => input.endsWith(':7'))).toBe(true);
    expect(state.inputs.some((input) => input.endsWith(':10'))).toBe(true);
    expect(await s.kit.checkInvariants()).toBeNull();
  } finally {
    await session.dispose();
  }
});

test('snapshot retries reach only their requester and produce one reply per request', async () => {
  const session = await roomVirtual().open(410_503);
  try {
    const s = await createNetworkSurface(session, 'retries');
    const load = monitorTraffic(s);
    const room = present(s.kit.clients.get('eve')?.room(), 'spectator');
    const prior = s.snapshots.get('alice');
    for (let attempt = 1; attempt <= 12; attempt++) {
      room.live.send(RequestSimulationSnapshot({ version: 1 }));
      await s.kit.drain();
      expect(load.snapshots).toBe(attempt);
      expect(s.snapshots.get('alice')).toBe(prior);
    }
    expect(session.network.inFlight()).toBe(0);
  } finally {
    await session.dispose();
  }
});
