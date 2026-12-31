import { expect, test } from 'bun:test';
import type { Scenario } from '@platform/deterministic-scenario-shared/scenario';
import {
  parseScenario,
  scenarioId,
} from '@platform/deterministic-scenario-shared/scenario';

const SCENARIO: Scenario = {
  target: 'test/mailbox@sound',
  fidelity: 'in-process',
  seed: 7,
  input: { players: ['ann', 'bob'] },
  network: {
    latencyMeanMs: 5,
    latencyJitterMs: 1,
    dropProbability: 0.1,
    duplicateProbability: 0,
    reorderWindowMs: 0,
    partitionProbability: 0,
    healProbability: 0,
  },
  steps: [
    { action: 'post', args: ['ann', 3] },
    { action: 'elapse', args: [40] },
  ],
  decisions: {
    schedule: { rest: 'first', picks: [{ at: 3, index: 1 }] },
    network: {
      rest: 'reliable',
      picks: [
        { link: 'ann>office', nth: 0, deliveries: [] },
        {
          link: 'office>ann',
          nth: 1,
          deliveries: [4, 9],
          partition: 'healed',
        },
      ],
    },
  },
};

function changed(edit: (scenario: Record<string, unknown>) => void): unknown {
  const copy = structuredClone<Record<string, unknown>>(SCENARIO);
  edit(copy);
  return copy;
}

test('a scenario survives being written to a file and read back', () => {
  expect(parseScenario(JSON.parse(JSON.stringify(SCENARIO)))).toEqual(SCENARIO);
});

test('the moment a scenario starts at is kept', () => {
  const moment = { startsAt: 1_900_000_000_000, zone: 'Asia/Kolkata' };
  expect(
    parseScenario(changed((scenario) => Object.assign(scenario, moment)))
  ).toMatchObject(moment);
});

test('absent network faults and decisions mean none', () => {
  const plain = changed((scenario) => {
    delete scenario['network'];
    delete scenario['decisions'];
  });
  expect(parseScenario(plain)).toMatchObject({
    network: null,
    decisions: null,
  });
});

test.each<[string, string, unknown]>([
  ['target must be text', 'target', ''],
  ['fidelity must be one of in-process, localhost', 'fidelity', 'staging'],
  ['seed must be a whole number', 'seed', -1],
  ['zone must be one of UTC', 'zone', 'Mars/Olympus_Mons'],
  ['startsAt must be a whole number', 'startsAt', 0.5],
  ['network must be an object', 'network', 'slow'],
  ['steps must be a list', 'steps', {}],
  ['step action must be text', 'steps', [{ args: [] }]],
  ['step args must be a list', 'steps', [{ action: 'post', args: 'ann' }]],
  [
    'schedule.rest must be one of seeded, first',
    'decisions',
    { schedule: { rest: 'last', picks: [] } },
  ],
  [
    'network pick nth must be a whole number',
    'decisions',
    {
      network: {
        rest: 'reliable',
        picks: [{ link: 'a>b', nth: 0.5, deliveries: [] }],
      },
    },
  ],
  [
    'network pick partition must be one of cut, healed',
    'decisions',
    {
      network: {
        rest: 'reliable',
        picks: [{ link: 'a>b', nth: 0, deliveries: [], partition: 'frayed' }],
      },
    },
  ],
])('refuses a scenario because %s', (message, key, value) => {
  const broken = changed((scenario) => {
    scenario[key] = value;
  });
  expect(() => parseScenario(broken)).toThrow(message);
});

test('the identity of a scenario depends on its content, not on key order', () => {
  const { steps, seed, ...rest } = SCENARIO;
  expect(scenarioId({ seed, ...rest, steps })).toBe(scenarioId(SCENARIO));
  expect(scenarioId({ ...SCENARIO, seed: 8 })).not.toBe(scenarioId(SCENARIO));
});
