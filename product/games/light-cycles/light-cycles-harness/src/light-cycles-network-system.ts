import { BrokenContract } from '@platform/deterministic-scenario-shared/broken-contract';
import type { SystemDefinition } from '@platform/deterministic-scenario-shared/system-definition';
import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import { ROOM_VIRTUAL_RUNTIME } from '@platform/room-harness/boot';
import { defineSystem } from '@platform/test-runtime-shared/define-system';
import type { SimulationRoomParts } from '@product/game-session-harness/room-module-changes';
import {
  simulationRoomGame,
  simulationRoomResult,
} from '@product/game-session-harness/simulation-room-fixture';
import type { ArenaViolation } from './light-cycles-arena-invariants';
import {
  advanceArena,
  dropConnection,
  forgeCommand,
  holdSnapshots,
  impairLink,
  joinLateSpectator,
  replaceConnection,
  restoreConnection,
  settleArena,
  stallAuthority,
  steerRider,
  watchArenaFaults,
} from './light-cycles-network-actions';
import {
  absentRiders,
  authoritativeArena,
  devicesStayValid,
  sampleOf,
} from './light-cycles-network-properties';
import {
  createLightCyclesWorld,
  type LightCyclesPeer,
  type LightCyclesWorld,
} from './light-cycles-network-world';
import {
  decodeArena,
  LIGHT_CYCLES_QUAD_CODEC,
  LIGHT_CYCLES_TIMING,
} from './light-cycles-quad';

const SNAPSHOT_TICKS =
  LIGHT_CYCLES_TIMING.tickRate / LIGHT_CYCLES_TIMING.snapshotRate;

function convergenceLag(claim: string, detail = claim): ArenaViolation {
  return { claim, detail };
}

function lagOf(
  world: LightCyclesWorld,
  peer: LightCyclesPeer
): ArenaViolation | null {
  const latest = world.tap.latest();
  const sent = world.tap.lastSentTo(peer.id);
  const processed = peer.processed;
  if (latest === null || sent === null || processed === null)
    return convergenceLag('a device has no snapshot', 'has no snapshot');
  if (sent.tick < latest.tick - 2 * SNAPSHOT_TICKS)
    return convergenceLag(
      'a device lags behind the arena',
      `was last sent tick ${sent.tick} while the arena is at ${latest.tick}`
    );
  if (processed.epoch !== sent.epoch || processed.revision !== sent.revision)
    return convergenceLag(
      'a device did not process the latest revision',
      `processed revision ${processed.revision}, not the current ${sent.revision}`
    );
  if (processed.state !== sent.state)
    return convergenceLag(
      'a device decoded another arena',
      'decoded another arena'
    );
  const decoded = decodeArena(processed.state);
  if (
    decoded === null ||
    LIGHT_CYCLES_QUAD_CODEC.encode(decoded) !== sent.state
  )
    return convergenceLag(
      'a device cannot decode the arena exactly',
      'cannot decode the arena exactly'
    );
  return null;
}

function presentationLagOf(
  world: LightCyclesWorld,
  peer: LightCyclesPeer
): ArenaViolation | null {
  const view = peer.view;
  if (view === null || view.position === null)
    return convergenceLag('a device presents nothing', 'presents nothing');
  if (view.stale || view.paused)
    return convergenceLag(
      'a device presents a stale or paused arena',
      'presents a stale or paused arena'
    );
  const confirmed = peer.connection?.replica.confirmedPosition() ?? null;
  const recent = new Set(world.tap.emissions.slice(-16).map((e) => e.state));
  return confirmed !== null && recent.has(confirmed)
    ? null
    : convergenceLag(
        'a device confirmed an arena the authority did not just publish',
        'confirmed an arena the authority did not just publish'
      );
}

type SimulationResult = NonNullable<ReturnType<typeof simulationRoomResult>>;

function sameResult(
  seen: ReturnType<typeof simulationRoomResult>,
  final: SimulationResult
): boolean {
  return (
    seen?.id === final.id &&
    seen.revision === final.revision &&
    seen.position === final.position &&
    seen.outcome === final.outcome &&
    seen.reason === final.reason &&
    seen.tick === final.tick
  );
}

function completedArenaLagOf(position: string): ArenaViolation | null {
  const decoded = decodeArena(position);
  if (
    decoded?.phase !== 'completed' ||
    LIGHT_CYCLES_QUAD_CODEC.encode(decoded) !== position
  )
    return convergenceLag(
      'a device cannot decode the completed arena exactly',
      'cannot decode the completed arena exactly'
    );
  return null;
}

function resultLagOf(
  peer: LightCyclesPeer,
  seen: ReturnType<typeof simulationRoomResult>,
  final: SimulationResult
): ArenaViolation | null {
  if (peer.connection !== null)
    return convergenceLag(
      'a device still presents a live arena after the game ended',
      'still presents a live arena after the game ended'
    );
  if (!sameResult(seen, final))
    return convergenceLag(
      'a device has not received the committed final arena and result',
      'has not received the committed final arena and result'
    );
  if (peer.view?.position !== final.position)
    return convergenceLag(
      'a device does not present the committed final arena',
      'does not present the committed final arena'
    );
  return completedArenaLagOf(final.position);
}

type SimulationGame = NonNullable<ReturnType<typeof simulationRoomGame>>;

function cancelledLagOf(
  peer: LightCyclesPeer,
  seen: ReturnType<typeof simulationRoomGame>,
  cancelled: SimulationGame
): ArenaViolation | null {
  if (peer.connection !== null)
    return convergenceLag(
      'a device still presents a live arena after the game was cancelled',
      'still presents a live arena after the game was cancelled'
    );
  if (
    seen?.id !== cancelled.id ||
    seen.revision !== cancelled.revision ||
    seen.status !== 'cancelled'
  )
    return convergenceLag(
      'a device has not received the cancelled game state',
      'has not received the cancelled game state'
    );
  return peer.view === null
    ? null
    : convergenceLag(
        'a device still displays a live view after the game was cancelled',
        'still displays a live view after the game was cancelled'
      );
}

function convergenceViolations(world: LightCyclesWorld): ArenaViolation[] {
  const committed = world.kit.server.getCommittedState();
  const final = simulationRoomResult(committed);
  const game = simulationRoomGame(committed);
  const cancelled = game?.status === 'cancelled' ? game : null;
  return [...world.peers.values()].flatMap((peer) => {
    const client = world.kit.clients.get(peer.id);
    const room = client?.room();
    if (peer.dropped || !client?.isSynced() || !room)
      return [
        convergenceLag(
          'a device is not connected',
          `${peer.id} is not connected`
        ),
      ];
    const state = room.state.read();
    const lag =
      final !== null
        ? resultLagOf(peer, simulationRoomResult(state), final)
        : cancelled !== null
          ? cancelledLagOf(peer, simulationRoomGame(state), cancelled)
          : (lagOf(world, peer) ?? presentationLagOf(world, peer));
    return lag === null
      ? []
      : [convergenceLag(lag.claim, `${peer.id} ${lag.detail}`)];
  });
}

export function checkDevicesConverge(world: LightCyclesWorld): void {
  const problems = convergenceViolations(world);
  const first = problems.toSorted((a, b) =>
    a.claim < b.claim ? -1 : a.claim > b.claim ? 1 : 0
  )[0];
  if (first !== undefined)
    throw new BrokenContract(
      first.claim,
      problems.map(({ detail }) => detail).join('\n')
    );
}

const LIGHT_CYCLES_NETWORK_ACTIONS = [
  steerRider,
  forgeCommand,
  advanceArena,
  dropConnection,
  restoreConnection,
  replaceConnection,
  impairLink,
  holdSnapshots,
  stallAuthority,
  joinLateSpectator,
  settleArena,
] as const;

export function lightCyclesNetworkSystem(parts: SimulationRoomParts = {}) {
  return defineSystem({
    name: 'light-cycles-quad-network',
    runtimes: [ROOM_VIRTUAL_RUNTIME],
    create: (session) => createLightCyclesWorld(session, parts),
    actions: LIGHT_CYCLES_NETWORK_ACTIONS,
    properties: [authoritativeArena, absentRiders, devicesStayValid],
  });
}

function readLightCyclesTimeline(world: LightCyclesWorld) {
  return {
    publications: world.tap.emissions.map(
      (e) => `${e.epoch}#${e.revision}@${e.tick}:${e.atMs}:${e.state}`
    ),
    inputs: world.tap.inputs.map(
      (item) =>
        `${item.client}:${item.input.playerId}:${item.input.sequence}@${item.atMs}`
    ),
    rejections: world.tap.rejections.map(
      (item) => `${item.client}:${item.reason}`
    ),
  };
}

function retiredCrashKeys(world: LightCyclesWorld): Set<string> {
  const retirements = new Set<string>();
  for (const emission of world.tap.emissions) {
    const state = sampleOf(emission).state;
    for (const crash of state.crashes)
      if (crash.cause === 'retired')
        retirements.add(`${state.round}:${crash.seat}`);
  }
  return retirements;
}

function readLightCyclesNetwork(world: LightCyclesWorld) {
  const latest = world.tap.latest();
  const committed = world.kit.server.getCommittedState();
  const final = simulationRoomResult(committed);
  const game = simulationRoomGame(committed);
  const state = decodeArena(final?.position ?? latest?.state ?? '');
  const retirements = retiredCrashKeys(world);
  return {
    publications: world.tap.emissions.length,
    tick: final?.tick ?? latest?.tick ?? 0,
    result:
      final?.outcome ?? (game?.status === 'cancelled' ? 'cancelled' : null),
    round: state?.round ?? 0,
    scores: state?.scores ?? [],
    retirements: retirements.size,
    rejections: world.tap.rejections.length,
    forged: world.forged.length,
    absences: world.absences.length,
    convergence: convergenceViolations(world).map(({ detail }) => detail),
    errors: world.errors,
  };
}

const ARENA_RULE = {
  domain: 'multiplayer',
  scope: 'one Quad arena, its riders and spectators',
  guarantee: 'safety',
  timing: 'step',
  severity: 'high',
  evidence: 'published snapshots, commands, refusals and device presentations',
  basis:
    'product/games/light-cycles/light-cycles-harness/tests/light-cycles-network.property.test.ts',
  needs: ['virtualTime'],
  trust: 'proven',
} as const;

export const LIGHT_CYCLES_NETWORK: SystemDefinition<LightCyclesWorld> = {
  id: 'light-cycles-quad-network',
  title: 'Four Light Cycles riders over ordered room connections',
  domain: 'multiplayer',
  sources: [
    'product/games/light-cycles/light-cycles-harness',
    'product/games/light-cycles/light-cycles-shared',
    'product/play/game-simulation-shared',
  ],
  mechanisms: ['invariant', 'fault-injection', 'model-based'],
  simulation:
    'Real rooms and device replicas use virtual time and ordered links. A steering policy stands in for each rider.',
  system: lightCyclesNetworkSystem(),
  actions: LIGHT_CYCLES_NETWORK_ACTIONS,
  watchFaults: watchArenaFaults,
  faults: {
    dropConnection: {
      fault: 'disconnect',
      level: 'ordinary',
      boundary: 'device to room',
      contract: 'A player or a spectator can lose the connection in any round.',
    },
    replaceConnection: {
      fault: 'lifecycle-race',
      level: 'ordinary',
      boundary: 'room connection ownership',
      contract:
        'A new connection may take over while the previous one is still connected.',
    },
    impairLink: {
      fault: 'latency',
      level: 'ordinary',
      boundary: 'ordered room socket',
      contract: 'Delivery time varies independently on each socket.',
    },
    holdSnapshots: {
      fault: 'latency',
      level: 'harsh',
      boundary: 'room to device',
      contract: 'A stalled reader can receive a backlog of snapshots in order.',
    },
    stallAuthority: {
      fault: 'timeout',
      level: 'harsh',
      boundary: 'arena simulation timer',
      contract: 'A busy authority may miss several timer deadlines.',
    },
  },
  invariants: [
    {
      ...ARENA_RULE,
      id: authoritativeArena.name,
      property: authoritativeArena.name,
      contract:
        'Each publication is a legal arena transition and never acknowledges a forged command.',
    },
    {
      ...ARENA_RULE,
      id: absentRiders.name,
      property: absentRiders.name,
      contract:
        'The arena keeps running, retires an absent rider after the grace period and grants at most one live connection per rider.',
    },
    {
      ...ARENA_RULE,
      id: devicesStayValid.name,
      property: devicesStayValid.name,
      contract:
        'A device presents valid positions without rewinding the round.',
    },
    {
      ...ARENA_RULE,
      id: 'devices-converge',
      timing: 'settled',
      guarantee: 'recovery',
      contract:
        'After reconnection every device displays the recent arena or the same final score and result.',
      check: ({ surface }) => checkDevicesConverge(surface),
    },
  ],
  observe: (world) => ({
    ...readLightCyclesNetwork(world),
    timeline: readLightCyclesTimeline(world),
  }),
  settle: async ({ run, timeline }) => {
    if (timeline.at(-1)?.action !== settleArena.name)
      await run.apply(settleArena);
  },
  maxSteps: 32,
};

export const LIGHT_CYCLES_NETWORK_TARGET = systemTarget(LIGHT_CYCLES_NETWORK);
