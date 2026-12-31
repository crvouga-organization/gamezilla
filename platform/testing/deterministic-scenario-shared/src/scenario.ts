import type { TimeZone } from '@platform/clock-shared/time-zones';
import { TIME_ZONES } from '@platform/clock-shared/time-zones';
import type { DecisionPlan } from '@platform/test-runtime-shared/decisions';
import type { JsonValue } from '@platform/test-runtime-shared/json';
import { assertJsonValue } from '@platform/test-runtime-shared/json';
import type { NetworkFaults } from '@platform/test-runtime-shared/network-state';
import type { Moment } from '@platform/test-runtime-shared/runtime-types';
import { digestJson } from './digest';
import type { Fidelity } from './taxonomy';
import { FIDELITIES } from './taxonomy';

export type ScenarioStep = {
  readonly action: string;
  readonly args: readonly JsonValue[];
};

export type Scenario = Moment & {
  readonly target: string;
  readonly fidelity: Fidelity;
  readonly seed: number;
  readonly input: JsonValue;
  readonly network: NetworkFaults | null;
  readonly steps: readonly ScenarioStep[];
  readonly decisions: DecisionPlan | null;
};

export type ScenarioSetup = Omit<Scenario, 'target' | 'steps'>;

export const HOME_ZONE: TimeZone = 'UTC';

type JsonRecord = { readonly [key: string]: JsonValue };

function isRecord(value: JsonValue | undefined): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function record(value: JsonValue | undefined, path: string): JsonRecord {
  if (!isRecord(value)) throw new TypeError(`${path} must be an object`);
  return value;
}

function list(value: JsonValue | undefined, path: string): JsonValue[] {
  if (!Array.isArray(value)) throw new TypeError(`${path} must be a list`);
  return value;
}

function text(value: JsonValue | undefined, path: string): string {
  if (typeof value !== 'string' || value.length === 0)
    throw new TypeError(`${path} must be text`);
  return value;
}

function count(value: JsonValue | undefined, path: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)
    throw new TypeError(`${path} must be a whole number`);
  return value;
}

function amount(value: JsonValue | undefined, path: string): number {
  if (typeof value !== 'number' || value < 0)
    throw new TypeError(`${path} must be a non-negative number`);
  return value;
}

function choice<const T extends string>(
  value: JsonValue | undefined,
  allowed: readonly T[],
  path: string
): T {
  const found = allowed.find((entry) => entry === value);
  if (found === undefined)
    throw new TypeError(`${path} must be one of ${allowed.join(', ')}`);
  return found;
}

export function momentOf({ startsAt, zone }: Moment): Moment {
  return {
    ...(startsAt === undefined ? {} : { startsAt }),
    ...(zone === undefined ? {} : { zone }),
  };
}

function parseMoment({ startsAt = null, zone = null }: JsonRecord): Moment {
  return {
    ...(startsAt === null ? {} : { startsAt: count(startsAt, 'startsAt') }),
    ...(zone === null ? {} : { zone: choice(zone, TIME_ZONES, 'zone') }),
  };
}

function parseNetwork(value: JsonValue | undefined): NetworkFaults | null {
  if (value === null || value === undefined) return null;
  const faults = record(value, 'network');
  return {
    latencyMeanMs: amount(faults['latencyMeanMs'], 'latencyMeanMs'),
    latencyJitterMs: amount(faults['latencyJitterMs'], 'latencyJitterMs'),
    dropProbability: amount(faults['dropProbability'], 'dropProbability'),
    duplicateProbability: amount(
      faults['duplicateProbability'],
      'duplicateProbability'
    ),
    reorderWindowMs: amount(faults['reorderWindowMs'], 'reorderWindowMs'),
    partitionProbability: amount(
      faults['partitionProbability'],
      'partitionProbability'
    ),
    healProbability: amount(faults['healProbability'], 'healProbability'),
  };
}

function parseSchedule(
  value: JsonValue
): NonNullable<DecisionPlan['schedule']> {
  const plan = record(value, 'decisions.schedule');
  return {
    rest: choice(plan['rest'], ['seeded', 'first'], 'schedule.rest'),
    picks: list(plan['picks'], 'schedule.picks').map((entry) => {
      const pick = record(entry, 'schedule pick');
      return {
        at: count(pick['at'], 'schedule pick at'),
        index: count(pick['index'], 'schedule pick index'),
      };
    }),
  };
}

function parseMessages(value: JsonValue): NonNullable<DecisionPlan['network']> {
  const plan = record(value, 'decisions.network');
  return {
    rest: choice(plan['rest'], ['seeded', 'reliable'], 'network.rest'),
    picks: list(plan['picks'], 'network.picks').map((entry) => {
      const pick = record(entry, 'network pick');
      const partition = pick['partition'];
      return {
        link: text(pick['link'], 'network pick link'),
        nth: count(pick['nth'], 'network pick nth'),
        deliveries: list(pick['deliveries'], 'deliveries').map((ms) =>
          amount(ms, 'delivery')
        ),
        ...(partition === undefined
          ? {}
          : {
              partition: choice(
                partition,
                ['cut', 'healed'],
                'network pick partition'
              ),
            }),
      };
    }),
  };
}

function parseDecisions(value: JsonValue | undefined): DecisionPlan | null {
  if (value === null || value === undefined) return null;
  const plan = record(value, 'decisions');
  const { schedule, network } = plan;
  return {
    ...(schedule === undefined ? {} : { schedule: parseSchedule(schedule) }),
    ...(network === undefined ? {} : { network: parseMessages(network) }),
  };
}

export function parseScenario(value: unknown): Scenario {
  const source = record(assertJsonValue(value), 'scenario');
  return {
    target: text(source['target'], 'target'),
    fidelity: choice(source['fidelity'], FIDELITIES, 'fidelity'),
    seed: count(source['seed'], 'seed'),
    input: source['input'] ?? null,
    ...parseMoment(source),
    network: parseNetwork(source['network']),
    steps: list(source['steps'], 'steps').map((entry) => {
      const step = record(entry, 'step');
      return {
        action: text(step['action'], 'step action'),
        args: list(step['args'], 'step args'),
      };
    }),
    decisions: parseDecisions(source['decisions']),
  };
}

export function scenarioId(scenario: Scenario): string {
  return digestJson(scenario);
}
