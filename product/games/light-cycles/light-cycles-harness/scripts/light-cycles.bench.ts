// @io-wall-ok clock platform
import { join } from 'node:path';
import { present } from '@platform/assert-shared/present';
import { createNodeFsObjectStore } from '@platform/object-store-node-fs-server/impl-node-fs';
import { wallNodeFs } from '@platform/object-store-node-fs-server/wall-node-fs';
import { writeUtf8 } from '@platform/object-store-shared/helpers';
import { processLifecycle } from '@platform/os-server/process-lifecycle';
import { withSimulationBots } from '@product/game-simulation-shared/simulation-bots';
import { FixedStepSimulation } from '@product/game-simulation-shared/simulation-engine';
import {
  LIGHT_CYCLES_QUAD_CODEC,
  LIGHT_CYCLES_QUAD_SIMULATION,
} from '@product/light-cycles-harness/light-cycles-quad';
import {
  LIGHT_CYCLES_PROFILE_WORKLOAD,
  lightCyclesRoomProfile,
  primeLightCyclesProfile,
  readLightCyclesRoomProfile,
  sampleLightCyclesRoom,
} from '@product/light-cycles-harness/light-cycles-room-profile';
import { LIGHT_CYCLES_CONFIG } from '@product/light-cycles-shared/light-cycles-config';

const processPorts = processLifecycle();
const simulation = LIGHT_CYCLES_QUAD_SIMULATION;
const WINDOW_MS = 10_000;

function botArena() {
  const step = withSimulationBots(
    simulation.step,
    (['white', 'black', 'red', 'blue'] as const).map((side) => ({
      playerId: side,
      input: (
        state: unknown,
        context: Parameters<NonNullable<typeof simulation.bots>['input']>[3]
      ) =>
        present(simulation.bots, 'simulation.bots').input(
          state,
          side,
          'hard',
          context
        ),
    })),
    simulation.parseInput
  );
  const engine = new FixedStepSimulation(
    simulation.initialize('profile-bots'),
    step,
    { ...simulation.timing, seed: 'profile-bots' }
  );
  for (let tick = 0; tick < simulation.timing.tickRate * 5; tick++)
    engine.advanceTicks(1);
  return engine;
}

function botTicks() {
  const engine = botArena();
  const opening = engine.snapshot();
  return () => {
    if (simulation.result(engine.snapshot().state) !== null)
      engine.restore(opening);
    engine.advanceTicks(1);
  };
}

function botMovementTicks() {
  const engine = botArena();
  const { movementTicks } = LIGHT_CYCLES_CONFIG;
  const moves = Array.from({ length: 32 }, () => {
    engine.advanceTicks(movementTicks - 1);
    const snapshot = engine.snapshot();
    const state = LIGHT_CYCLES_QUAD_CODEC.decode(
      simulation.codec.encode(snapshot.state)
    );
    if (
      state?.phase !== 'running' ||
      (state.phaseTick + 1) % movementTicks !== 0 ||
      state.riders.some((rider) => !rider.alive)
    )
      throw new Error('Expected a four-rider movement tick');
    engine.advanceTicks(1);
    return snapshot;
  });
  let index = 0;
  return () => {
    engine.restore(present(moves[index], 'movement snapshot'));
    engine.advanceTicks(1);
    index = (index + 1) % moves.length;
  };
}

// Rotate through real positions so an unchanged benchmark fixture cannot
// turn the uncached measurement into a repeated board read.
function codecRoundTrip(stride: number) {
  const codec = LIGHT_CYCLES_QUAD_CODEC;
  const engine = botArena();
  const states = Array.from({ length: 32 }, () => {
    const state = present(
      codec.decode(simulation.codec.encode(engine.current())),
      'profile state'
    );
    engine.advanceTicks(stride);
    return state;
  });
  if (
    stride === LIGHT_CYCLES_CONFIG.movementTicks &&
    new Set(states.map((state) => state.trails)).size !== states.length
  )
    throw new Error('Expected a distinct trail grid for every movement');
  let index = 0;
  return () => {
    const encoded = codec.encode(present(states[index], 'profile state'));
    index = (index + 1) % states.length;
    if (codec.decode(encoded) === null)
      throw new Error('Profile arena did not round-trip');
  };
}

function measure(
  name: string,
  operation: () => void,
  operationsPerBatch: number
) {
  const batch = () => {
    for (let i = 0; i < operationsPerBatch; i++) operation();
  };
  for (let i = 0; i < 20; i++) batch();
  Bun.gc(true);
  const samples: number[] = [];
  for (let i = 0; i < 200; i++) {
    const start = Bun.nanoseconds();
    batch();
    samples.push((Bun.nanoseconds() - start) / operationsPerBatch / 1000);
  }
  samples.sort((a, b) => a - b);
  const percentile = (fraction: number) =>
    Number(
      present(
        samples[Math.ceil(samples.length * fraction) - 1],
        'samples[Math.ceil(samples.length * fraction) - 1]'
      ).toFixed(3)
    );
  return {
    name,
    samples: samples.length,
    operationsPerBatch,
    batchMeanOperationUs: {
      median: percentile(0.5),
      p95: percentile(0.95),
      p99: percentile(0.99),
    },
  };
}

async function profileRoom(spectators: number) {
  await using run = await lightCyclesRoomProfile.run({
    seed: 7331,
    args: { spectators },
  });
  await run.apply(primeLightCyclesProfile);
  const cpu = processPorts.resources().cpuMilliseconds;
  const start = Bun.nanoseconds();
  await run.apply(sampleLightCyclesRoom, WINDOW_MS);
  const elapsedMs = (Bun.nanoseconds() - start) / 1_000_000;
  const cpuMs = processPorts.resources().cpuMilliseconds - cpu;
  const sample = await run.read(readLightCyclesRoomProfile);
  if (sample === null || sample.phase === null)
    throw new Error('Profile produced no valid room sample');
  if (sample.phase === 'completed')
    throw new Error('Profile ended before its measurement window completed');
  return {
    ...sample,
    integratedWallMs: Number(elapsedMs.toFixed(3)),
    integratedProcessCpuMs: cpuMs,
    integratedWallMsPerVirtualSecond: Number(
      (elapsedMs / (sample.virtualMs / 1000)).toFixed(3)
    ),
  };
}

const rooms: Awaited<ReturnType<typeof profileRoom>>[] = [];
const report = {
  format: 'light-cycles-profile.v1',
  runtime: `bun ${Bun.version}`,
  platform: process.platform,
  architecture: process.arch,
  timing:
    'elapsed wall time; percentiles of per-operation means in batches, not individual-tick tail latency',
  roomScope:
    'in-process real room server, clients, session and authority on virtual time, ordered links and JSON wire accounting; excludes sockets, TLS, remote storage and rendering',
  workload: {
    ...LIGHT_CYCLES_PROFILE_WORKLOAD,
    windowMs: WINDOW_MS,
    seed: 7331,
  },
  arenaBytes: simulation.codec.encode(botArena().snapshot().state).length,
  simulation: [
    measure(
      'fixed-step Quad tick + four hard bots + result check',
      botTicks(),
      16
    ),
    measure(
      'restore + Quad movement tick with four live hard bots',
      botMovementTicks(),
      1
    ),
    measure(
      'uncached Quad arena encode + decode',
      codecRoundTrip(LIGHT_CYCLES_CONFIG.movementTicks),
      16
    ),
    measure('consecutive Quad ticks encode + decode', codecRoundTrip(1), 16),
  ],
  rooms,
};
for (const spectators of [0, 2, 20]) rooms.push(await profileRoom(spectators));
const encoded = `${JSON.stringify(report, null, 2)}\n`;
const output = createNodeFsObjectStore({
  rootDir: join(import.meta.dirname, '..', '.cache', 'performance'),
  fs: wallNodeFs(),
  layout: 'tree',
});
await writeUtf8(
  output,
  'light-cycles-profile.json',
  encoded,
  'application/json'
);
processPorts.writeOutput(encoded);
