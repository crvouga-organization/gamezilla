import type { ScenarioStep } from '@platform/deterministic-scenario-shared/scenario';
import { FRAMEWORK_MUTATIONS } from '@platform/sync-engine-shared/acknowledge-write-rejection';
import { isMergeableArgs } from '@platform/test-runtime-shared/args-merge';
import {
  assertJsonValue,
  canonicalJsonStringify,
} from '@platform/test-runtime-shared/json';
import {
  AUTH_STATUSES,
  CORRUPTION_VARIANTS,
  CRASH_EVENTS,
  HOLD_TRAFFIC,
  HTTP_FAULTS,
  NETWORK_PROFILES,
  pubsubFaults,
  SCHEMA_VARIANTS,
  SKEW_MS_VALUES,
  STORAGE_PRESSURES,
  STORAGE_TAMPERS,
} from './catalog';
import { exampleApp } from './example-app-app';
import { notesAllWithColorQuery } from './hardening-fixtures';
import { SHARED_NOTES } from './sync-writes';
import { NOTES_ALL_TOPIC } from './topics';

const FIRST_VALUES: Readonly<Record<string, readonly unknown[]>> = {
  publishFault: [1, 2, 'next'],
  pruneServerArtifacts: [-1_000_000],
  armPubsubFault: [
    ...pubsubFaults(exampleApp.pack.fuzzDropTopic),
    ...CORRUPTION_VARIANTS.map((variant) => ({
      kind: 'corruptPubsubPayload',
      variant,
      topic: NOTES_ALL_TOPIC,
    })),
    ...CORRUPTION_VARIANTS.map((variant) => ({
      kind: 'corruptPubsubPayload',
      variant,
    })),
  ],
};

const SECOND_VALUES: Readonly<Record<string, readonly unknown[]>> = {
  partition: ['sync'],
  pauseNetwork: HOLD_TRAFFIC,
  resumeNetwork: HOLD_TRAFFIC,

  armCrashAt: CRASH_EVENTS,
  auth: AUTH_STATUSES,
  restartWithSchema: SCHEMA_VARIANTS,
  skew: SKEW_MS_VALUES,
  tamperLocalStorage: STORAGE_TAMPERS,
};

const MUTATIONS = [
  ...Object.keys(exampleApp.pack.mutationRegistry),
  ...FRAMEWORK_MUTATIONS.map(({ name }) => name),
];
const QUERIES = [
  ...Object.keys(exampleApp.pack.queryRegistry),
  notesAllWithColorQuery.name,
];
const NO_ARGS = new Set([
  'restoreNetwork',
  'serverCrash',
  'serverRestart',
  'brokerCrash',
]);

const isNode = (value: unknown): boolean =>
  typeof value === 'string' &&
  /^(?:c\d+|server|phone|tablet|(?:alice|bob|carol|dave)(?:-phone|-tablet)?)$/u.test(
    value
  );

function isOneOf(value: unknown, values: readonly unknown[]): boolean {
  if (value === undefined) return false;
  const given = canonicalJsonStringify(assertJsonValue(value));
  return values.some(
    (known) => canonicalJsonStringify(assertJsonValue(known)) === given
  );
}

type Operation = (input: Record<string, unknown>) => boolean;
const OPERATION: Readonly<Record<string, Operation>> = {
  addClient: (input) =>
    isNode(input['id']) &&
    isNode(input['actorId']) &&
    (input['inSpaces'] === undefined || typeof input['inSpaces'] === 'boolean'),
  write: (input) =>
    isNode(input['by']) &&
    isOneOf(input['note'], SHARED_NOTES) &&
    typeof input['refused'] === 'boolean',
  server: (input) =>
    isMergeableArgs(input['args']) &&
    isOneOf(input['name'], Object.keys(exampleApp.serverOps ?? {})),
  domain: (input) =>
    isMergeableArgs(input['args']) &&
    isNode(input['clientId']) &&
    isOneOf(input['mutation'], MUTATIONS) &&
    (input['pending'] === undefined || typeof input['pending'] === 'boolean'),
};

type CheckArgs = (args: ScenarioStep['args']) => boolean;
const detail: CheckArgs = (args) =>
  args.length === 3 &&
  typeof args[1] === 'string' &&
  typeof args[2] === 'string';
const query: CheckArgs = (args) =>
  args.length === 2 && isOneOf(args[1], QUERIES);
const DEVICE_ARGS: Readonly<Record<string, CheckArgs>> = {
  armStoragePressure: (args) =>
    (args.length === 2 && isOneOf(args[1], STORAGE_PRESSURES)) ||
    (args.length === 3 &&
      args[1] === 'tornTxnAfterStatement' &&
      typeof args[2] === 'number' &&
      Number.isSafeInteger(args[2]) &&
      args[2] > 0),
  armHttpFault: (args) => {
    const fault = args[1];
    if (args.length !== 2) return false;
    if (
      isMergeableArgs(fault) &&
      fault['kind'] === 'failMutationsInsideTxnAfter'
    ) {
      const after = fault['after'];
      return (
        typeof after === 'number' &&
        Number.isSafeInteger(after) &&
        after >= 0 &&
        Object.keys(fault).length === 2
      );
    }
    return isOneOf(fault, HTTP_FAULTS);
  },
  addPeerEngine: (args) => args.length === 2 && isNode(args[1]),
  tagNote: detail,
  colourNote: detail,
  subscribe: (args) => args.length === 1 || query(args),
  unsubscribe: query,
  setFaults: (args) =>
    isOneOf(args[1], HOLD_TRAFFIC) &&
    (args.length === 2 ||
      (args.length === 3 && isOneOf(args[2], Object.keys(NETWORK_PROFILES)))),
};

function validDeviceArgs({ action, args }: ScenarioStep): boolean {
  if (!isNode(args[0])) return false;
  const check = DEVICE_ARGS[action];
  if (check !== undefined) return check(args);
  const values = SECOND_VALUES[action];
  return values === undefined
    ? args.length === 1
    : args.length === 2 && isOneOf(args[1], values);
}

const restartArgs: CheckArgs = (args) =>
  args.length === 0 || (args.length === 1 && args[0] === 'keepNetwork');

export function isSyncStep(step: ScenarioStep): boolean {
  const { action, args } = step;
  const [first] = args;
  if (NO_ARGS.has(action)) return args.length === 0;
  if (action === 'brokerRestart') return restartArgs(args);
  const values = FIRST_VALUES[action];
  if (values !== undefined) return args.length === 1 && isOneOf(first, values);
  const operation = OPERATION[action];
  if (operation !== undefined)
    return args.length === 1 && isMergeableArgs(first) && operation(first);
  return validDeviceArgs(step);
}
