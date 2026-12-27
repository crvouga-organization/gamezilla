import { expect, test } from 'bun:test';
import { exploreFaults } from '@platform/deterministic-scenario-shared/fault-exploration';
import type { ScenarioOutcome } from '@platform/deterministic-scenario-shared/outcome';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import type { ScenarioStep } from '@platform/deterministic-scenario-shared/scenario';
import type { ScenarioTarget } from '@platform/deterministic-scenario-shared/target';
import { BROADCAST_TARGET } from '../src/broadcast-target';
import { OBJECT_TARGET } from '../src/object-target';

const step = (action: string, ...args: number[]) => ({ action, args });

function faultNames(target: ScenarioTarget) {
  return target.actions
    .filter(({ fault }) => fault !== null)
    .map(({ name }) => name)
    .sort();
}

async function play(target: ScenarioTarget, ...steps: ScenarioStep[]) {
  const result = await replayScenario(
    target,
    {
      target: target.id,
      seed: 11,
      fidelity: 'in-process',
      input: null,
      decisions: null,
      network: null,
      steps,
    },
    null
  );
  expect(result.failure).toBeNull();
  expect(result.timeline).toHaveLength(steps.length);
  const names = faultNames(target);
  for (const { sites } of result.timeline)
    expect(Object.keys(sites ?? {}).sort()).toEqual(names);
  return result;
}

function fired({ timeline }: ScenarioOutcome) {
  return timeline.flatMap(({ step: index, sites }) =>
    Object.entries(sites ?? {}).flatMap(([name, choices]) =>
      choices
        .filter((choice) => choice.fired)
        .map(({ args }) => [index, name, ...args])
    )
  );
}

async function checkSweep(target: ScenarioTarget, ...steps: ScenarioStep[]) {
  const base = await play(target, ...steps);
  const report = await exploreFaults({
    target,
    base,
    maxReplays: 100,
    expired: () => false,
    limits: null,
  });
  expect(report.failures).toEqual([]);
  expect(report.complete).toBe(true);
  expect(Object.keys(report.byFault).sort()).toEqual(faultNames(target));
  expect(report.fired).toBe(report.candidates);
  expect(report.byPhase).toContainEqual(
    expect.objectContaining({
      action: 'answerIsLost',
      phase: 'before-ack',
      unconfirmed: 0,
    })
  );
  expect(
    report.byPhase.find((row) => row.action === 'answerIsLost')?.fired
  ).toBeGreaterThan(0);
}

test('all broadcast faults replay at their recorded sites, including initial and renewed connections', async () => {
  await checkSweep(
    BROADCAST_TARGET,
    step('announce', 0),
    step('connectionDies', 1),
    step('elapse', 4_000)
  );
});

test('hub and socket faults require a state change on the selected connection', async () => {
  const result = await play(
    BROADCAST_TARGET,
    step('connectionDies', 2),
    step('connectionStalls', 0, 4_000),
    step('connectionStalls', 0, 4_000),
    step('connectionGoesSilent', 1),
    step('connectionGoesSilent', 1),
    step('connectionDies', 2),
    step('connectionDies', 2),
    step('hubSleeps'),
    step('hubSleeps'),
    step('hubRestarts'),
    step('hubRestarts')
  );
  expect(fired(result)).toEqual([
    [1, 'connectionStalls', 0, 4_000],
    [3, 'connectionGoesSilent', 1],
    [5, 'connectionDies', 2],
    [7, 'hubSleeps'],
    [9, 'hubRestarts'],
  ]);
  expect(result.timeline[5]?.sites?.['connectionStalls']).toEqual([]);
  expect(result.timeline[10]?.sites?.['connectionDies']).toEqual([]);
});

test('only a server publish consumes a lost request or answer, and only a reconnect consumes a ticket fault', async () => {
  const result = await play(
    BROADCAST_TARGET,
    step('join', 0, 0),
    step('requestIsLost'),
    step('answerIsLost'),
    step('ticketExpires', 1),
    step('ticketIsNotSent', 2),
    step('tell', 0, 0),
    step('announce', 0),
    step('announce', 0),
    step('hubRestarts'),
    step('elapse', 4_000)
  );
  expect(fired(result)).toEqual([
    [6, 'answerIsLost'],
    [7, 'requestIsLost'],
    [8, 'hubRestarts'],
    [9, 'ticketExpires', 1],
    [9, 'ticketIsNotSent', 2],
  ]);
});

test('all five S3 faults replay on the right user, request and response type', async () => {
  await checkSweep(
    OBJECT_TARGET,
    step('put', 2, 0),
    step('put', 2, 1),
    step('list', 2),
    step('read', 2, 1),
    step('changeWhileReading', 2, 0, 0)
  );
});

test('a cache hit, missing body or complete page cannot confirm a response fault', async () => {
  const result = await play(
    OBJECT_TARGET,
    step('put', 1, 0),
    step('bodyBreaksOff', 1),
    step('read', 1, 0),
    step('read', 0, 0),
    step('bodyBreaksOff', 2),
    step('read', 2, 1),
    step('list', 0),
    step('pageIsShort', 0),
    step('list', 0),
    step('elapse', 501),
    step('read', 1, 0)
  );
  expect(fired(result)).toEqual([[10, 'bodyBreaksOff', 1]]);
  expect(result.timeline[2]?.sites?.['requestIsLost']).toEqual([]);
  expect(result.timeline[3]?.sites?.['bodyBreaksOff']).toMatchObject([
    { args: [0] },
  ]);
  expect(result.timeline[6]?.sites?.['pageIsShort']).toEqual([]);
});

test('a later request in a concurrent step is separately injectable', async () => {
  const race = step('changeWhileReading', 2, 0, 0);
  const result = await play(
    OBJECT_TARGET,
    race,
    step('answerIsLost', 2, 2),
    step('put', 0, 1),
    race,
    step('answerIsLost', 2),
    race
  );
  expect(
    result.timeline[0]?.sites?.['answerIsLost']?.map(({ args }) => args)
  ).toEqual([[2], [2, 2]]);
  expect(fired(result)).toEqual([
    [3, 'answerIsLost', 2, 2],
    [5, 'answerIsLost', 2],
  ]);
  expect(result.timeline[5]?.sites?.['requestIsLost']).toEqual([]);
});

test('overlapping server publishes keep their positions without displacing an armed loss', async () => {
  const pair = {
    action: 'together',
    args: [[step('announce', 0), step('announce', 1)]],
  };
  const result = await play(
    BROADCAST_TARGET,
    pair,
    step('requestIsLost', 2),
    pair,
    step('requestIsLost'),
    pair
  );
  expect(
    result.timeline[0]?.sites?.['requestIsLost']?.map(({ args }) => args)
  ).toEqual([[], [2]]);
  expect(fired(result)).toEqual([
    [2, 'requestIsLost', 2],
    [4, 'requestIsLost'],
  ]);
  expect(result.timeline[4]?.sites?.['answerIsLost']).toEqual([]);
});
