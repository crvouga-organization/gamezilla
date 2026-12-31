// @io-wall-ok environment
import { startAfresh } from '@platform/cache-shared/fresh-start';
import type { Timers } from '@platform/clock-shared/types';
import { createSeededCreateId } from '@platform/uuid-shared/seeded-create-id';
import type { VirtualClock } from './clock';
import { createVirtualClock, timeOfDay } from './clock';
import { createRuntime, disposeHooks } from './create-runtime';
import type { DecisionPlan, Decisions } from './decisions';
import { createDecisions } from './decisions';
import { enterTimeZone } from './enter-time-zone';
import { createNetwork } from './network';
import type { Network } from './network-state';
import { RELIABLE_NETWORK } from './network-state';
import { createRngInternal } from './rng';
import type {
  Capability,
  Endpoint,
  Moment,
  Ports,
  Runtime,
  Session,
  VirtualTimeRuntimeOptions,
} from './runtime-types';
import { CapabilityError } from './runtime-types';
import type { Scheduler } from './scheduler-api';
import { createVirtualScheduler } from './scheduler-api';
import { createTimers } from './timers';
import type { TraceRecorder } from './trace';
import { createTraceRecorder } from './trace';

const VIRTUAL_CAPS: readonly Capability[] = [
  'virtualTime',
  'partition',
  'trace',
  'decisions',
];

function makeEndpoint(network: Network, id: string): Endpoint {
  return {
    id,
    send(to, payload) {
      network.send(id, to, payload);
    },
    listen(deliver) {
      network.register(id, deliver);
    },
    unlisten() {
      network.unregister(id);
    },
  };
}

function wrapNetworkCaps(
  network: Network,
  caps: ReadonlySet<Capability>
): Network {
  const guard = () => {
    if (!caps.has('partition')) throw new CapabilityError('partition');
  };
  return {
    ...network,
    partition(a, b) {
      guard();
      network.partition(a, b);
    },
    heal(a, b) {
      guard();
      network.heal(a, b);
    },
    healAll() {
      guard();
      network.healAll();
    },
    restore(healthy) {
      guard();
      network.restore(healthy);
    },
  };
}

type RngInternal = ReturnType<typeof createRngInternal>;

type VirtualWorld = {
  readonly clock: VirtualClock;
  readonly scheduler: Scheduler;
  readonly timers: Timers;
  readonly network: Network;
  readonly trace: TraceRecorder;
  readonly decisions: Decisions;
  readonly caps: ReadonlySet<Capability>;
  readonly startTime: number;
  readonly leaveZone: (() => void) | undefined;
  readonly leaveStart: () => void;
  readonly waitForIdleOverride: VirtualTimeRuntimeOptions['waitForIdle'];
  readonly beforeAct: VirtualTimeRuntimeOptions['beforeAct'];
  readonly advanceTimeOverride: VirtualTimeRuntimeOptions['advanceTime'];
  readonly forks: Map<string, Session<Ports>>;
  readonly disposeHooks: (() => void | Promise<void>)[];
  readonly lifecycle: { disposed: boolean };
};

async function disposeWorld(world: VirtualWorld): Promise<void> {
  if (world.lifecycle.disposed) return;
  world.lifecycle.disposed = true;
  try {
    await disposeHooks(world.disposeHooks);
  } finally {
    for (const s of world.forks.values()) s.ports.network.unlisten();
    world.scheduler.underlying.reset(world.startTime);
    world.leaveStart();
    world.leaveZone?.();
  }
}

function makeVirtualSession(
  world: VirtualWorld,
  name: string,
  rng: RngInternal
): Session<Ports> {
  const ports: Ports = {
    clock: timeOfDay(world.clock),
    timers: world.timers,
    rng,
    createId: createSeededCreateId(rng._seeded.fork('ids').random),
    random: rng._seeded.fork('io').random,
    network: makeEndpoint(world.network, name),
  };
  const session: Session<Ports> = {
    ports,
    scheduler: world.scheduler,
    network: world.network,
    trace: world.trace,
    decisions: world.decisions.log,
    resumeSampling: world.decisions.resumeSampling,
    withSeededNetwork: world.decisions.withSeededNetwork,
    startRecovery: world.decisions.startRecovery,
    caps: world.caps,
    fork(childName) {
      const existing = world.forks.get(childName);
      if (existing !== undefined) return existing;
      const childRng = {
        ...rng.fork(childName),
        _seeded: rng._seeded.fork(childName),
      };
      const child = makeVirtualSession(world, childName, childRng);
      world.forks.set(childName, child);
      return child;
    },
    async waitForIdle() {
      if (world.waitForIdleOverride !== undefined) {
        await world.waitForIdleOverride(session);
        return;
      }
      await world.scheduler.waitForIdle();
    },
    async beforeAct() {
      await world.beforeAct?.(session);
    },
    async advanceTime(ms) {
      if (world.advanceTimeOverride !== undefined) {
        await world.advanceTimeOverride(session, ms);
        return;
      }
      await world.scheduler.advance(ms);
    },
    onDispose(fn) {
      world.disposeHooks.push(fn);
    },
    dispose: () => disposeWorld(world),
  };
  return session;
}

type OpenRequest = {
  readonly seed: number | bigint | string;
  readonly plan: DecisionPlan | undefined;
  readonly moment: Moment | undefined;
};

async function openVirtualSession(
  opts: VirtualTimeRuntimeOptions | undefined,
  caps: ReadonlySet<Capability>,
  { seed, plan, moment }: OpenRequest
): Promise<Session<Ports>> {
  const startTime = moment?.startsAt ?? opts?.startTime ?? 0;
  const rootRng = createRngInternal(seed);
  const clock = createVirtualClock(startTime);
  const trace: TraceRecorder = createTraceRecorder();
  const decisions = createDecisions(plan);
  const scheduler = createVirtualScheduler({
    clock,
    choiceRng: rootRng._seeded.fork('sched'),
    decisions,
    trace,
  });
  const timers = createTimers(scheduler.underlying);
  const network = wrapNetworkCaps(
    createNetwork({
      scheduler: scheduler.underlying,
      rng: rootRng._seeded.fork('net'),
      faults: opts?.network ?? RELIABLE_NETWORK,
      decisions,
      trace,
    }),
    caps
  );
  return makeVirtualSession(
    {
      clock,
      scheduler,
      timers,
      network,
      trace,
      decisions,
      caps,
      startTime,
      leaveZone:
        moment?.zone === undefined ? undefined : enterTimeZone(moment.zone),
      leaveStart: startAfresh(),
      waitForIdleOverride: opts?.waitForIdle,
      beforeAct: opts?.beforeAct,
      advanceTimeOverride: opts?.advanceTime,
      forks: new Map(),
      disposeHooks: [],
      lifecycle: { disposed: false },
    },
    'root',
    rootRng
  );
}

export function virtualTimeRuntime(
  opts?: VirtualTimeRuntimeOptions
): Runtime<Ports> {
  const caps = new Set<Capability>(VIRTUAL_CAPS);
  return createRuntime({
    caps,
    open: (seed, plan, moment) =>
      openVirtualSession(opts, caps, { seed, plan, moment }),
  });
}
