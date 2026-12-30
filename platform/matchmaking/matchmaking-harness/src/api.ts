import type { ScenarioStep } from '@platform/deterministic-scenario-shared/scenario';
import type { JsonValue } from '@platform/test-runtime-shared/json';
import { GROUP_SIZES, PEOPLE, PLACES, POOLS } from './matchmaking-people';
import type { Begin, TargetWait } from './matchmaking-requests';

export type MatchmakingHarnessBackend = 'sqlite' | 'postgres' | 'postgres-live';

type Check = (value: JsonValue | undefined) => boolean;
type Fields<T> = { [K in keyof T]-?: Check };

function oneOf(...choices: readonly JsonValue[]): Check {
  return (value) => value !== undefined && choices.includes(value);
}

function optional(check: Check): Check {
  return (value) => value === undefined || check(value);
}

function record(fields: Readonly<Record<string, Check>>): Check {
  const entries = Object.entries(fields);
  return (value) =>
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.keys(value).every((key) => Object.hasOwn(fields, key)) &&
    entries.every(([key, check]) => check(value[key]));
}

function tuple(...checks: readonly Check[]) {
  return (args: readonly JsonValue[]) =>
    args.length <= checks.length && checks.every((check, i) => check(args[i]));
}

const text: Check = (value) => typeof value === 'string';
const flag: Check = (value) => typeof value === 'boolean';
const index: Check = (value) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const positive: Check = (value) => index(value) && value !== 0;
const range: Check = (value) =>
  typeof value === 'number' &&
  Number.isFinite(value) &&
  (value === -1 || value >= 0);
const person = oneOf(...PEOPLE, 'dave', 'eve');
const place = oneOf(...PLACES, 'computer');
const server = oneOf(0, 1, 2);
const device = { person, place: optional(place) };

const begin = {
  ...device,
  server: optional(server),
  via: optional(oneOf('server', 'http')),
  rating: (value) => value === null || Number.isFinite(value),
  range,
  pool: optional(oneOf(...POOLS, 'nearby', 'elsewhere')),
  groupSize: optional(oneOf(...GROUP_SIZES, 4)),
  ref: optional(text),
  requestId: optional(text),
  region: optional(text),
  mode: optional(text),
} satisfies Fields<Begin>;

const target = {
  ...device,
  server: optional(server),
  via: optional(oneOf('server')),
  whose: optional(record({ of: person, back: index })),
  participantId: optional(text),
} satisfies Fields<TargetWait>;

const steps: Readonly<Record<string, (args: readonly JsonValue[]) => boolean>> =
  {
    wait: tuple(record(begin)),
    stop: tuple(record(target)),
    changeRange: tuple(record({ ...target, range })),
    requestArrivesAgain: tuple(index, server, optional(place)),
    setAvailable: tuple(
      record({ person, available: flag, server: optional(server) })
    ),
    setRestriction: tuple(
      record({
        people: (value) =>
          Array.isArray(value) && value.length === 2 && value.every(person),
        restricted: flag,
      })
    ),
    connection: tuple(record({ ...device, connected: flag })),
    ready: tuple(server),
    pairUp: tuple(server),
    pairUpEverywhere: tuple(),
    statementFails: tuple(positive, optional(positive)),
    answerIsLost: tuple(optional(positive), optional(positive)),
    httpStatus: tuple(person, text),
  };

export function isMatchmakingStep({ action, args }: ScenarioStep): boolean {
  return Object.hasOwn(steps, action) && steps[action]?.(args) === true;
}
