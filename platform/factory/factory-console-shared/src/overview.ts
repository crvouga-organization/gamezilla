import {
  arrayOf,
  checked,
  type Guard,
  isBoolean,
  isObjectValue,
  isSafeInteger,
  isString,
  objectOf,
  optional,
} from '@platform/factory-shared/checked-shape';

const TRIGGERS = ['schedule', 'manual', 'push', 'item', 'other'] as const;
const PHASES = ['waiting', 'running', 'done'] as const;
const OUTCOMES = [
  'success',
  'failure',
  'cancelled',
  'skipped',
  'other',
  'none',
] as const;
const AUTHORS = ['factory', 'person'] as const;
const ROLES = ['enabled'] as const;

function oneOf<const T extends string>(values: readonly T[]): Guard<T> {
  return (value): value is T => values.some((entry) => entry === value);
}

const isTexts: Guard<Readonly<Record<string, string>>> = (
  value
): value is Readonly<Record<string, string>> =>
  isObjectValue(value) && Object.values(value).every(isString);

const isReference = objectOf({ id: isString, title: isString, url: isString });
const isWorkItem = objectOf({
  id: isString,
  title: isString,
  url: isString,
  createdAt: isString,
  labels: arrayOf(isString),
});
const isPullRequest = objectOf({
  id: isString,
  title: isString,
  url: isString,
  branch: isString,
  createdAt: isString,
  autoMerge: isBoolean,
  author: oneOf(AUTHORS),
});
const isRun = objectOf({
  id: isSafeInteger,
  title: isString,
  trigger: oneOf(TRIGGERS),
  phase: oneOf(PHASES),
  outcome: oneOf(OUTCOMES),
  createdAt: isString,
  updatedAt: isString,
  url: isString,
});
const isSetting = objectOf({
  name: isString,
  value: isString,
  role: optional(oneOf(ROLES)),
});
const isStatus = objectOf({
  paused: isBoolean,
  pauses: arrayOf(isReference),
  autoMerge: arrayOf(isReference),
});
const isOverview = objectOf({
  name: isString,
  providers: isTexts,
  links: isTexts,
  fetchedAt: isString,
  stale: isBoolean,
  errors: isTexts,
  status: optional(isStatus),
  settings: optional(arrayOf(isSetting)),
  queue: optional(arrayOf(isWorkItem)),
  triage: optional(arrayOf(isWorkItem)),
  requests: optional(arrayOf(isPullRequest)),
  factoryRuns: optional(arrayOf(isRun)),
  runs: optional(arrayOf(isRun)),
});

type Read<G> = G extends Guard<infer T> ? Readonly<T> : never;

export type WorkItem = Read<typeof isWorkItem>;
export type PullRequest = Read<typeof isPullRequest>;
export type Run = Read<typeof isRun>;
export type Setting = Read<typeof isSetting>;
export type Overview = Read<typeof isOverview>;

export function readOverview(payload: unknown): Overview {
  return checked(isOverview, payload, 'the console overview');
}

export function enabledSetting(
  overview: Pick<Overview, 'settings'> | undefined
): Setting | undefined {
  return overview?.settings?.find((setting) => setting.role === 'enabled');
}
