import { describe, expect, test } from 'bun:test';
import { createVirtualClock } from '@platform/test-runtime-shared/clock';
import { createDecisions } from '@platform/test-runtime-shared/decisions';
import { createNetwork } from '@platform/test-runtime-shared/network';
import { RELIABLE_NETWORK } from '@platform/test-runtime-shared/network-state';
import { createScheduler } from '@platform/test-runtime-shared/scheduler';
import { createTraceRecorder } from '@platform/test-runtime-shared/trace';
import { createSeededRng } from '@platform/uuid-shared/seeded-rng';

async function localSendDeliversWithoutRng(): Promise<void> {
  const clock = createVirtualClock(0);
  const scheduler = createScheduler(clock);
  const network = createNetwork({
    scheduler,
    rng: createSeededRng(1),
    faults: RELIABLE_NETWORK,
  });
  const got: unknown[] = [];
  network.register('a', (p) => {
    got.push(p);
  });
  network.send('a', 'a', { x: 1 });
  await scheduler.runFor(0);
  expect(got).toEqual([{ x: 1 }]);
}

async function persistentPartitionDropsAndHealRestores(): Promise<void> {
  const clock = createVirtualClock(0);
  const scheduler = createScheduler(clock);
  const network = createNetwork({
    scheduler,
    rng: createSeededRng(1),
  });
  const got: unknown[] = [];
  network.register('a', () => {});
  network.register('b', (p) => {
    got.push(p);
  });
  network.partition('a', 'b');
  network.send('a', 'b', 1);
  await scheduler.runFor(0);
  expect(got).toEqual([]);
  network.heal('a', 'b');
  network.send('a', 'b', 2);
  await scheduler.runFor(0);
  expect(got).toEqual([2]);
}

async function spontaneousHealIsReachable(): Promise<void> {
  const clock = createVirtualClock(0);
  const scheduler = createScheduler(clock);
  const network = createNetwork({
    scheduler,
    rng: createSeededRng(7),
    faults: {
      ...RELIABLE_NETWORK,
      healProbability: 1,
    },
  });
  const got: unknown[] = [];
  network.register('a', () => {});
  network.register('b', (p) => {
    got.push(p);
  });
  network.partition('a', 'b');
  network.send('a', 'b', 'healed');
  await scheduler.runFor(0);
  expect(got).toEqual(['healed']);
  expect(network.isPartitioned('a', 'b')).toBe(false);
}

async function holdReleaseFifoWithoutReFaulting(): Promise<void> {
  const clock = createVirtualClock(0);
  const scheduler = createScheduler(clock);
  const network = createNetwork({
    scheduler,
    rng: createSeededRng(1),
    faults: {
      ...RELIABLE_NETWORK,
      dropProbability: 1,
    },
  });
  const got: unknown[] = [];
  network.register('a', () => {});
  network.register('b', (p) => {
    got.push(p);
  });
  network.hold('k1');
  network.send('a', 'b', 1, { key: 'k1' });
  network.send('a', 'b', 2, { key: 'k1' });
  await scheduler.runFor(0);
  expect(got).toEqual([]);
  network.release('k1');
  await scheduler.runFor(0);
  expect(got).toEqual([1, 2]);
}

function overlayFaultsAndDefensiveCopies(): void {
  const clock = createVirtualClock(0);
  const scheduler = createScheduler(clock);
  const network = createNetwork({
    scheduler,
    rng: createSeededRng(1),
  });
  network.setFaults({
    ...RELIABLE_NETWORK,
    dropProbability: 0.5,
  });
  network.setFaults({ dropProbability: 0.1 }, 'k');
  const eff = network.faults('k');
  expect(eff.dropProbability).toBe(0.1);
  Reflect.set(eff, 'dropProbability', 0.9);
  expect(network.faults('k').dropProbability).toBe(0.1);
}

function invalidFaultsThrow(): void {
  const clock = createVirtualClock(0);
  const scheduler = createScheduler(clock);
  const network = createNetwork({
    scheduler,
    rng: createSeededRng(1),
  });
  expect(() =>
    network.setFaults({
      ...RELIABLE_NETWORK,
      dropProbability: 2,
    })
  ).toThrow(/invalid/);
}

async function rngGoldenDropThenDeliverSequence(): Promise<void> {
  const run = async (seed: number) => {
    const clock = createVirtualClock(0);
    const scheduler = createScheduler(clock);
    const trace = createTraceRecorder();
    const network = createNetwork({
      scheduler,
      rng: createSeededRng(seed).fork('net'),
      faults: {
        ...RELIABLE_NETWORK,
        dropProbability: 0.5,
      },
      trace,
    });
    const got: unknown[] = [];
    network.register('a', () => {});
    network.register('b', (p) => {
      got.push(p);
    });
    for (let i = 0; i < 8; i += 1) {
      network.send('a', 'b', i, { key: 'lane' });
    }
    await scheduler.runFor(0);
    return {
      got,
      records: trace.records().map((e) => e.type),
    };
  };
  const a = await run(12345);
  const b = await run(12345);
  expect(a).toEqual(b);
}

async function inFlightExcludesHeldAndSettlesToZeroOnDrops(): Promise<void> {
  const clock = createVirtualClock(0);
  const scheduler = createScheduler(clock);
  const network = createNetwork({
    scheduler,
    rng: createSeededRng(1),
  });
  network.register('a', () => {});
  network.register('b', () => {});
  expect(network.inFlight()).toBe(0);

  network.hold('k');
  network.send('a', 'b', 1, { key: 'k' });
  expect(network.inFlight()).toBe(0);
  network.release('k');
  expect(network.inFlight()).toBe(1);
  await scheduler.runFor(0);
  expect(network.inFlight()).toBe(0);

  network.send('a', 'b', 2);
  network.partition('a', 'b');
  await scheduler.runFor(0);
  expect(network.inFlight()).toBe(0);

  network.heal('a', 'b');
  network.send('a', 'b', 3);
  network.unregister('b');
  await scheduler.runFor(0);
  expect(network.inFlight()).toBe(0);
}

async function duplicateReusesMessageId(): Promise<void> {
  const clock = createVirtualClock(0);
  const scheduler = createScheduler(clock);
  const trace = createTraceRecorder();
  const network = createNetwork({
    scheduler,
    rng: createSeededRng(1),
    faults: {
      ...RELIABLE_NETWORK,
      duplicateProbability: 1,
    },
    trace,
  });
  network.register('a', () => {});
  network.register('b', () => {});
  network.send('a', 'b', 'x');
  await scheduler.runFor(0);
  const sends = trace
    .records()
    .filter((e) => e.type === 'network' && e.op === 'send');
  const delivers = trace
    .records()
    .filter((e) => e.type === 'network' && e.op === 'deliver');
  expect(sends).toHaveLength(1);
  expect(delivers).toHaveLength(2);
  expect(delivers[0]).toMatchObject({ detail: 0 });
  expect(delivers[1]).toMatchObject({ detail: 0 });
}

async function lossesBelongToOneRegistration(): Promise<void> {
  const scheduler = createScheduler(createVirtualClock(0));
  const network = createNetwork({ scheduler, rng: createSeededRng(1) });
  network.register('a', () => {});
  network.register('b', () => {});
  network.partition('a', 'b');
  network.send('a', 'b', 'cut');
  expect(network.lostSinceRegistered('b')).toBe(0);
  network.heal('a', 'b');
  network.setFaults({ dropProbability: 1 });
  network.send('a', 'b', 'lost');
  await scheduler.runFor(0);
  expect(network.lostSinceRegistered('a')).toBe(1);
  expect(network.lostSinceRegistered('b')).toBe(1);
  network.register('b', () => {});
  expect(network.lostSinceRegistered('b')).toBe(0);
}

function restoredNetworkOnlyDoesWhatItsFaultsAllow(): void {
  const late = { link: 'a>b', nth: 3, deliveries: [4] };
  const lost = { link: 'a>b', nth: 4, deliveries: [] };
  const decisions = createDecisions({
    network: {
      rest: 'reliable',
      picks: [
        { link: 'a>b', nth: 0, deliveries: [] },
        { link: 'a>b', nth: 1, deliveries: [0, 4] },
        { link: 'a>b', nth: 2, deliveries: [], partition: 'cut' },
        late,
        lost,
      ],
    },
  });
  const network = createNetwork({
    scheduler: createScheduler(createVirtualClock(0)),
    rng: createSeededRng(1),
    decisions,
  });
  network.partition('a', 'b');
  network.hold('a-to-b');
  network.setFaults({ dropProbability: 1 }, 'a-to-b');
  decisions.startRecovery();
  network.restore(RELIABLE_NETWORK);
  expect(network.held()).toEqual([]);
  expect(network.faults('a-to-b')).toEqual(RELIABLE_NETWORK);
  for (let nth = 0; nth < 4; nth++) network.send('a', 'b', nth);
  expect(network.partitions()).toEqual([]);
  expect(decisions.log().network).toEqual([late]);
  network.setFaults({ dropProbability: 0.5 });
  network.send('a', 'b', 'may be lost again');
  expect(decisions.log().network).toEqual([late, lost]);
}

describe('Network contract', () => {
  test('local send delivers without RNG', localSendDeliversWithoutRng);

  test(
    'persistent partition drops; heal restores',
    persistentPartitionDropsAndHealRestores
  );

  test(
    'spontaneous heal is reachable (heal-before-drop)',
    spontaneousHealIsReachable
  );

  test(
    'hold/release FIFO without re-faulting',
    holdReleaseFifoWithoutReFaulting
  );

  test('overlay faults + defensive copies', overlayFaultsAndDefensiveCopies);

  test('invalid faults throw', invalidFaultsThrow);

  test(
    'RNG golden: drop then deliver sequence',
    rngGoldenDropThenDeliverSequence
  );

  test(
    'inFlight excludes held and settles to zero on drops',
    inFlightExcludesHeldAndSettlesToZeroOnDrops
  );

  test('duplicate reuses messageId', duplicateReusesMessageId);

  test(
    'silent losses are counted until an endpoint registers again',
    lossesBelongToOneRegistration
  );

  test(
    'after the work a restored network only does what its faults allow',
    restoredNetworkOnlyDoesWhatItsFaultsAllow
  );
});
