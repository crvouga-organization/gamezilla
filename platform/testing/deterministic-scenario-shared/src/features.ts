import type { DecisionLog } from '@platform/test-runtime-shared/decisions';
import type { TimelineEntry } from './outcome';
import type { ActionSpec } from './target';

export type Observation = Readonly<Record<string, unknown>>;

const COUNT_BUCKETS = [0, 1, 2, 5, 10, 25, 100] as const;
const LABEL = /^[a-z][a-z _-]{0,23}$/i;
const MEMBER_LIMIT = 24;

export function countBucket(value: number): string {
  if (!Number.isFinite(value)) return 'unbounded';
  if (value < 0) return 'negative';
  const at = COUNT_BUCKETS.find((limit) => value <= limit);
  return at === undefined ? 'many' : `≤${String(at)}`;
}

function scalarBucket(value: unknown): string {
  if (value === null || value === undefined) return 'none';
  if (typeof value === 'number') return countBucket(value);
  if (typeof value === 'boolean') return String(value);
  if (typeof value === 'string')
    return LABEL.test(value) ? value : `text ${countBucket(value.length)}`;
  if (Array.isArray(value)) return `list ${countBucket(value.length)}`;
  return typeof value === 'object'
    ? `map ${countBucket(Object.keys(value).length)}`
    : typeof value;
}

function memberBuckets(value: unknown): readonly string[] {
  if (typeof value !== 'object' || value === null) return [];
  const members: unknown[] = Object.values(value);
  return [...new Set(members.slice(0, MEMBER_LIMIT).map(scalarBucket))].sort();
}

export function abstractState(
  observation: Observation
): ReadonlyMap<string, string> {
  const state = new Map<string, string>();
  for (const [key, value] of Object.entries(observation)) {
    const members = memberBuckets(value);
    state.set(
      key,
      members.length === 0
        ? scalarBucket(value)
        : `${scalarBucket(value)} {${members.join('|')}}`
    );
  }
  return state;
}

export function changedKeys(
  before: ReadonlyMap<string, string>,
  after: ReadonlyMap<string, string>
): readonly string[] {
  return [...after.keys()].filter((key) => before.get(key) !== after.get(key));
}

export function performedFeature(action: string): string {
  return `act:${action}`;
}

export function stepFeatures(args: {
  readonly action: string;
  readonly previous: string | null;
  readonly before: ReadonlyMap<string, string>;
  readonly after: ReadonlyMap<string, string>;
}): readonly string[] {
  const { action, before, after } = args;
  const features = [performedFeature(action)];
  if (args.previous !== null) features.push(`pair:${args.previous}>${action}`);
  for (const key of changedKeys(before, after))
    features.push(
      `state:${key}=${after.get(key) ?? 'none'}`,
      `edge:${action}:${key}:${before.get(key) ?? 'none'}→${after.get(key) ?? 'none'}`
    );
  return features;
}

export function faultFeatures(
  timeline: readonly TimelineEntry[],
  actions: ReadonlyMap<string, ActionSpec>
): readonly string[] {
  const features: string[] = [];
  let previous = 'start';
  let active: string | null = null;
  for (const entry of timeline) {
    for (const [name, sites] of Object.entries(entry.sites ?? {})) {
      if (!actions.get(name)?.fault) continue;
      features.push(`watch:${name}`);
      if (sites.length > 0) features.push(`site:${name}`);
      if (sites.some((site) => site.fired)) features.push(`fired:${name}`);
    }
    const fault = actions.get(entry.action)?.fault ?? null;
    if (fault !== null) {
      features.push(
        `fault:${fault.fault}`,
        `inject:${fault.fault}@${previous}`
      );
      active = fault.fault;
    } else if (active !== null) {
      features.push(`recover:${active}>${entry.action}`);
      active = null;
    }
    previous = entry.action;
  }
  return features;
}

export function decisionFeatures(log: DecisionLog): readonly string[] {
  const contested = log.schedule.filter(({ size }) => size > 1);
  const reordered = contested.filter(({ index }) => index > 0);
  const features = [
    `race:contested ${countBucket(contested.length)}`,
    `race:reordered ${countBucket(reordered.length)}`,
  ];
  for (const { deliveries, partition } of log.network) {
    if (partition !== undefined) features.push(`wire:${partition}`);
    if (deliveries.length === 0) features.push('wire:lost');
    if (deliveries.length > 1) features.push('wire:duplicated');
  }
  return features;
}
