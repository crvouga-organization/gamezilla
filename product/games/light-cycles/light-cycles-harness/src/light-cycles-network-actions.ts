import { present } from '@platform/assert-shared/present';
import { watchRoomInjections } from '@platform/room-harness/connection-faults';
import { roomNetKey } from '@platform/room-harness/network';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import { gen } from '@platform/test-runtime-shared/fast-check';
import { simulationRoomGame } from '@product/game-session-harness/simulation-room-fixture';
import type { LightCyclesSeat } from '@product/light-cycles-shared/light-cycles-config';
import {
  type ForgeryKind,
  forgeLightCyclesCommand,
} from './light-cycles-network-forgery';
import { NETWORK_INPUTS } from './light-cycles-network-inputs';
import {
  addLightCyclesPeer,
  LIGHT_CYCLES_LATE_SPECTATOR,
  type LightCyclesPeerId,
  type LightCyclesWorld,
} from './light-cycles-network-world';
import { decodeArena, LIGHT_CYCLES_RIDERS, seatOf } from './light-cycles-quad';
import { type SteerStyle, steeringFor } from './light-cycles-steering-policy';

function connectedPeers({ peers, kit }: LightCyclesWorld) {
  return [...peers.values()].filter(
    ({ id, dropped }) => !dropped && kit.clients.get(id)?.isConnected()
  );
}

function activeArena({ kit }: LightCyclesWorld) {
  return (
    simulationRoomGame(kit.server.getCommittedState())?.status === 'active'
  );
}

function linkChoices(world: LightCyclesWorld) {
  if (!activeArena(world)) return [];
  return connectedPeers(world).flatMap(({ id }) => {
    const current = world.network.faults(roomNetKey(id, 'toClient'));
    return [80, 150]
      .filter(
        (ms) => ms !== current.latencyMeanMs || current.latencyJitterMs !== 0
      )
      .map((ms) => [id, ms, 0]);
  });
}

export const watchArenaFaults = watchRoomInjections<LightCyclesWorld>({
  dropConnection: (world) => connectedPeers(world).map(({ id }) => [id]),
  replaceConnection: (world) =>
    connectedPeers(world)
      .filter(
        ({ id }) => world.kit.server.connectionIdsForActor(id, id).length > 0
      )
      .map(({ id }) => [id]),
  impairLink: linkChoices,
  holdSnapshots: (world) =>
    activeArena(world)
      ? connectedPeers(world).flatMap(({ id }) => [
          [id, 300],
          [id, 1200],
        ])
      : [],
  stallAuthority: (world) =>
    activeArena(world) && world.probe.outstanding() > 0
      ? [[150], [400], [1000]]
      : [],
});

export const steerRider = defineAction({
  name: 'steerRider',
  weight: NETWORK_INPUTS.steerRider.weight,
  sample: () => gen(NETWORK_INPUTS.steerRider.args),
  act: async (
    world: LightCyclesWorld,
    seat: LightCyclesSeat,
    style: SteerStyle
  ) => {
    const peer = present(
      world.peers.get(LIGHT_CYCLES_RIDERS[seat]),
      'world.peers.get(LIGHT_CYCLES_RIDERS[seat])'
    );
    const state =
      peer.processed === null ? null : decodeArena(peer.processed.state);
    if (state !== null)
      for (const heading of steeringFor(state, seat, style))
        peer.connection?.replica.control(seat, { round: state.round, heading });
    await world.kit.runFor(100);
  },
});

export const forgeCommand = defineAction({
  name: 'forgeCommand',
  weight: NETWORK_INPUTS.forgeCommand.weight,
  sample: () => gen(NETWORK_INPUTS.forgeCommand.args),
  act: async (world: LightCyclesWorld, kind: ForgeryKind) => {
    forgeLightCyclesCommand(world, kind);
    await world.kit.runFor(100);
  },
});

export const advanceArena = defineAction({
  name: 'advanceArena',
  weight: NETWORK_INPUTS.advanceArena.weight,
  sample: () => gen(NETWORK_INPUTS.advanceArena.args),
  act: async (world: LightCyclesWorld, ms: number) => {
    if (!Number.isSafeInteger(ms) || ms < 1 || ms > 5000)
      throw new Error('advance the arena by 1 to 5000 ms');
    await world.kit.runFor(ms);
  },
});

export const dropConnection = defineAction({
  name: 'dropConnection',
  weight: NETWORK_INPUTS.dropConnection.weight,
  sample: () => gen(NETWORK_INPUTS.dropConnection.args),
  act: async (world: LightCyclesWorld, id: LightCyclesPeerId) => {
    const peer = world.peers.get(id);
    if (peer === undefined || peer.dropped) return;
    const latest = world.tap.latest();
    const leftFrom = world.session.ports.clock.now();
    const client = present(world.kit.clients.get(id), 'a joined arena peer');
    const connected = client.isConnected();
    await world.kit.node(id).disconnect();
    if (connected && !client.isConnected())
      world.kit.faultFired('dropConnection', [id]);
    peer.dropped = true;
    const seat = seatOf(id);
    if (seat !== null)
      world.absences.push({
        seat,
        leftAtMs: leftFrom,
        tickBefore: latest?.tick ?? 0,
        tickBeforeAtMs: latest?.atMs ?? leftFrom,
        returnedAtMs: null,
      });
    await world.kit.runFor(50);
  },
});

async function restorePeer(
  world: LightCyclesWorld,
  id: LightCyclesPeerId
): Promise<void> {
  const peer = world.peers.get(id);
  if (peer === undefined || !peer.dropped) return;
  const absence = world.absences.findLast(
    (item) => item.seat === peer.seat && item.returnedAtMs === null
  );
  if (absence !== undefined)
    absence.returnedAtMs = world.session.ports.clock.now();
  await world.kit.node(id).reconnect();
  peer.dropped = false;
}

export const restoreConnection = defineAction({
  name: 'restoreConnection',
  weight: NETWORK_INPUTS.restoreConnection.weight,
  sample: () => gen(NETWORK_INPUTS.restoreConnection.args),
  act: async (world: LightCyclesWorld, id: LightCyclesPeerId) => {
    await restorePeer(world, id);
    await world.kit.runFor(50);
  },
});

export const replaceConnection = defineAction({
  name: 'replaceConnection',
  weight: NETWORK_INPUTS.replaceConnection.weight,
  sample: () => gen(NETWORK_INPUTS.replaceConnection.args),
  act: async (world: LightCyclesWorld, id: LightCyclesPeerId) => {
    const peer = world.peers.get(id);
    if (peer === undefined || peer.dropped) return;
    const before = world.kit.server.connectionIdsForActor(id, id);
    await world.kit.node(id).takeOver();
    const after = world.kit.server.connectionIdsForActor(id, id);
    if (before.length > 0 && after.some((key) => !before.includes(key)))
      world.kit.faultFired('replaceConnection', [id]);
    for (const connection of before)
      world.retired.push({ identity: id, id: connection });
    await world.kit.runFor(50);
  },
});

export const impairLink = defineAction({
  name: 'impairLink',
  weight: NETWORK_INPUTS.impairLink.weight,
  sample: () => gen(NETWORK_INPUTS.impairLink.args),
  act: async (
    world: LightCyclesWorld,
    id: LightCyclesPeerId,
    latencyMs: number,
    jitterMs: number
  ) => {
    if (!world.peers.has(id)) return;
    const keys = [roomNetKey(id, 'toClient'), roomNetKey(id, 'toServer')];
    const prior = world.network.faults(roomNetKey(id, 'toClient'));
    if (
      prior.latencyMeanMs === latencyMs &&
      prior.latencyJitterMs === jitterMs
    ) {
      await world.kit.runFor(50);
      return;
    }
    world.links.get(id)?.restore();
    world.links.set(
      id,
      world.kit.net(id).set({
        latencyMeanMs: latencyMs,
        latencyJitterMs: jitterMs,
        dropProbability: 0,
      })
    );
    if (latencyMs > 0 || jitterMs > 0)
      world.network.onNextDelay(keys, prior, () =>
        world.kit.faultFired('impairLink', [id, latencyMs, jitterMs])
      );
    await world.kit.runFor(50);
  },
});

export const holdSnapshots = defineAction({
  name: 'holdSnapshots',
  weight: NETWORK_INPUTS.holdSnapshots.weight,
  sample: () => gen(NETWORK_INPUTS.holdSnapshots.args),
  act: async (world: LightCyclesWorld, id: LightCyclesPeerId, ms: number) => {
    if (!world.peers.has(id)) return;
    const before = world.tap.lastSentTo(id);
    const held = world.kit.net(id).set({ toClient: 'hold' });
    try {
      await world.kit.runFor(ms);
      if (
        world.network.isHeld(roomNetKey(id, 'toClient')) &&
        world.tap.lastSentTo(id) !== before
      )
        world.kit.faultFired('holdSnapshots', [id, ms]);
    } finally {
      held.restore();
    }
    await world.kit.drain();
  },
});

export const stallAuthority = defineAction({
  name: 'stallAuthority',
  weight: NETWORK_INPUTS.stallAuthority.weight,
  sample: () => gen(NETWORK_INPUTS.stallAuthority.args),
  act: async (world: LightCyclesWorld, ms: number) => {
    const now = world.session.ports.clock.now();
    world.stalls.push({ fromMs: now, toMs: now + ms });
    const before = world.probe.lateness().totalMs;
    world.probe.stall(ms);
    await world.kit.runFor(ms + 50);
    if (world.probe.lateness().totalMs > before)
      world.kit.faultFired('stallAuthority', [ms]);
  },
});

export const joinLateSpectator = defineAction({
  name: 'joinLateSpectator',
  weight: NETWORK_INPUTS.joinLateSpectator.weight,
  sample: () => gen(NETWORK_INPUTS.joinLateSpectator.args),
  act: async (world: LightCyclesWorld) => {
    if (world.peers.has(LIGHT_CYCLES_LATE_SPECTATOR)) return;
    await addLightCyclesPeer(world, LIGHT_CYCLES_LATE_SPECTATOR);
    await world.kit.runFor(100);
  },
});

export const settleArena = defineAction({
  name: 'settleArena',
  pool: false,
  act: async (world: LightCyclesWorld) => {
    for (const effect of world.links.values()) effect.restore();
    world.links.clear();
    await world.kit.drain();
    for (const id of world.peers.keys()) await restorePeer(world, id);
    await world.kit.runFor(1200);
  },
});
