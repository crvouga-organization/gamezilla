import { expect, test } from 'bun:test';
import type { TimelineEntry } from '@platform/deterministic-scenario-shared/outcome';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import type {
  Scenario,
  ScenarioStep,
} from '@platform/deterministic-scenario-shared/scenario';
import {
  HOLD_TRAFFIC,
  NETWORK_PROFILES,
  SKEW_MS_VALUES,
} from '@platform/sync-engine-harness/catalog';
import { SYNC_TARGET, syncSetup } from '@platform/sync-engine-harness/system';

const WRITE = {
  action: 'write',
  args: [{ by: 'c0', note: 1, refused: false }],
};
const RELIABLE = { network: { rest: 'reliable', picks: [] } } as const;

async function run(
  steps: ScenarioStep[],
  decisions: Scenario['decisions'] = null
) {
  const result = await replayScenario(
    SYNC_TARGET,
    {
      ...syncSetup(117),
      target: SYNC_TARGET.id,
      input: {
        atAppPace: false,
        clientCount: 2,
        liveResendOnReconnect: false,
        rowImageFanout: false,
      },
      decisions,
      steps,
    },
    null
  );
  expect(result.failure).toBeNull();
  expect(result.commands.skipped).toBe(0);
  return result.timeline;
}

function hits(entry: TimelineEntry) {
  return Object.entries(entry.sites ?? {}).flatMap(([action, sites]) =>
    sites.filter((site) => site.fired).map(({ args }) => ({ action, args }))
  );
}

test('one unchanged device cannot claim an effect just because another device is eligible', async () => {
  const actions = [
    { action: 'auth', args: ['c0', 'refreshUnavailable'] },
    { action: 'offline', args: ['c0'] },
    { action: 'skew', args: ['server', 60_000] },
    { action: 'disconnect', args: ['c0'] },
    { action: 'partition', args: ['c0', 'sync'] },
    { action: 'crash', args: ['c0'] },
  ];
  const timeline = await run(actions.flatMap((step) => [step, step]));
  expect(timeline.map(hits)).toEqual(actions.flatMap((step) => [[step], []]));
  expect(timeline.at(-1)?.sites?.['crash']).toEqual([
    { args: ['c1'], placement: 'after' },
  ]);
});

test('cutting one HTTP link leaves a similarly named device reachable', async () => {
  const first = { action: 'partition', args: ['c10', 'sync'] };
  const second = { action: 'partition', args: ['c1', 'sync'] };
  const timeline = await run([
    { action: 'addClient', args: [{ id: 'c10', actorId: 'c10' }] },
    first,
    second,
  ]);
  expect(timeline.flatMap(hits)).toEqual([first, second]);
});

test('storage damage requires a matching row and a failed open cannot confirm a fresh database', async () => {
  const queued = {
    action: 'tamperLocalStorage',
    args: ['c0', 'corruptQueuedArgs'],
  };
  const failed = { action: 'failNextOpen', args: ['c0'] };
  const offline = { action: 'offline', args: ['c0'] };
  const timeline = await run([
    { action: 'tamperLocalStorage', args: ['c0', 'flipDomainRow'] },
    queued,
    offline,
    WRITE,
    queued,
    failed,
    { action: 'restart', args: ['c0'] },
  ]);
  const options = timeline.map(({ sites }) =>
    sites?.['tamperLocalStorage']?.map((site) => site.args)
  );
  expect(options[0]).not.toContainEqual(['c0', 'flipDomainRow']);
  expect(options[1]).not.toContainEqual(queued.args);
  expect(options[3]).toContainEqual(queued.args);
  expect(options[3]).not.toContainEqual(['c1', 'corruptQueuedArgs']);
  expect(timeline.map(hits)).toEqual([
    [],
    [],
    [offline],
    [],
    [queued],
    [],
    [failed],
  ]);
});

test('a full disk leaves a commit crash armed for the next pending save', async () => {
  const crash = {
    action: 'armCrashAt',
    args: ['c0', 'afterNextLocalWriteCommit'],
  };
  const full = { action: 'armStoragePressure', args: ['c0', 'sqliteFull'] };
  const pending = {
    clientId: 'c0',
    mutation: 'pendingNote',
    args: { id: 'n0', body: 'pending' },
    pending: true,
  };
  const timeline = await run([
    crash,
    full,
    WRITE,
    { action: 'domain', args: [pending] },
  ]);
  expect(timeline.map(hits)).toEqual([[], [], [full], [crash]]);
  expect(
    timeline[2]?.sites?.['armCrashAt']?.some(
      (site) => site.phase === 'after-commit'
    )
  ).toBe(false);
});

test('a delayed upload can crash the writer before acknowledgment only if it is still running', async () => {
  const crash = {
    action: 'armCrashAt',
    args: ['c0', 'afterNextMutationsPostAccepted'],
  };
  for (const stopped of [false, true]) {
    const timeline = await run([
      { action: 'setFaults', args: ['c0', 'sync', 'slow'] },
      crash,
      WRITE,
      ...(stopped ? [{ action: 'crash', args: ['c0'] }] : []),
      { action: 'elapse', args: [2500] },
    ]);
    const arrival = timeline.at(-1);
    expect(arrival?.changed).toContain('decided');
    expect(arrival?.changed.includes('devices')).toBe(!stopped);
    const sites = arrival?.sites?.['armCrashAt']?.filter(
      (site) => site.phase === 'before-ack'
    );
    expect(sites).toMatchObject(
      stopped ? [] : [{ args: crash.args, fired: true }]
    );
  }
});

test('network and version controls fire only on the affected request or push', async () => {
  for (const fault of [
    { action: 'protocolCut', args: ['c0'] },
    { action: 'freeze', args: ['c0'] },
    { action: 'pauseNetwork', args: ['c0', 'all'] },
    { action: 'pauseNetwork', args: ['c1', 'live'] },
    { action: 'setFaults', args: ['c1', 'live', 'slow'] },
    { action: 'setFaults', args: ['c0', 'sync'] },
  ]) {
    const timeline = await run([fault, WRITE]);
    expect(timeline.map(hits)).toEqual([[], [fault]]);
  }
});

test('a held request cannot also confirm a latency profile or a second hold', async () => {
  const held = { action: 'pauseNetwork', args: ['c0', 'all'] };
  const timeline = await run([
    held,
    { action: 'freeze', args: ['c0'] },
    { action: 'setFaults', args: ['c0', 'sync', 'slow'] },
    WRITE,
  ]);
  expect(timeline.map(hits)).toEqual([[], [], [], [held]]);
});

test('reliable delivery with zero delay does not confirm a probabilistic profile', async () => {
  const timeline = await run(
    [{ action: 'setFaults', args: ['c0', 'sync', 'mild'] }, WRITE],
    RELIABLE
  );
  expect(timeline.flatMap(hits)).toEqual([]);
  const options = timeline[1]?.sites?.['setFaults']?.map((site) => site.args);
  expect(options).toContainEqual(['c0', 'sync', 'slow']);
  expect(options).not.toContainEqual(['c0', 'sync', 'mild']);
  expect(options).toContainEqual(['c0', 'live', 'unreliable']);
});

test('pinned network decisions outside a profile cannot confirm it', async () => {
  for (const deliveries of [[], [10], [40, 40]]) {
    const timeline = await run(
      [{ action: 'setFaults', args: ['c0', 'sync', 'slow'] }, WRITE],
      {
        network: {
          rest: 'reliable',
          picks: [{ link: 'http:c0>http:server', nth: 1, deliveries }],
        },
      }
    );
    expect(timeline.flatMap(hits)).toEqual([]);
  }
});

test('an empty fleet still reports each monitored action, including both stopped services', async () => {
  const server = { action: 'serverCrash', args: [] };
  const broker = { action: 'brokerCrash', args: [] };
  const result = await replayScenario(
    SYNC_TARGET,
    {
      ...syncSetup(),
      target: SYNC_TARGET.id,
      steps: [server, broker, { action: 'elapse', args: [2500] }],
    },
    null
  );
  expect(result.failure).toBeNull();
  expect(result.timeline.map(hits)).toEqual([[server], [broker], []]);
  const sites = result.timeline.at(-1)?.sites;
  for (const { name, fault } of SYNC_TARGET.actions) {
    if (fault && name !== 'skew') expect(sites?.[name]).toEqual([]);
  }
  expect(sites?.['skew']?.map(({ args }) => args)).toEqual(
    SKEW_MS_VALUES.filter((ms) => ms !== 0).map((ms) => ['server', ms])
  );
});

test('each active flow can sample every profile during a deterministic sweep', async () => {
  const [entry] = await run([WRITE], RELIABLE);
  const choices = entry?.sites?.['setFaults'] ?? [];
  for (const id of ['c0', 'c1']) {
    for (const traffic of HOLD_TRAFFIC) {
      for (const profile of Object.keys(NETWORK_PROFILES))
        expect(choices).toContainEqual({
          args: [id, traffic, profile],
          placement: 'before',
          fired: false,
          seededNetwork: true,
        });
    }
  }
});

test('protocolCut for a client that was never created finishes without error', async () => {
  const result = await replayScenario(
    SYNC_TARGET,
    {
      ...syncSetup(27),
      target: SYNC_TARGET.id,
      input: {
        atAppPace: false,
        clientCount: 1,
        liveResendOnReconnect: false,
        rowImageFanout: false,
      },
      decisions: {
        schedule: { rest: 'first', picks: [] },
        network: { rest: 'reliable', picks: [] },
      },
      steps: [{ action: 'protocolCut', args: ['c3'] }],
    },
    null
  );
  expect(result.failure).toBeNull();
  expect(result.commands.skipped).toBe(0);
});
