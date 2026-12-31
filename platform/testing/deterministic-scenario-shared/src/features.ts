import type { TimeZone } from '@platform/clock-shared/time-zones';
import { offsetMs } from '@platform/clock-shared/time-zones';
import type { DecisionLog } from '@platform/test-runtime-shared/decisions';
import type { FaultSite } from '@platform/test-runtime-shared/fault-sites';
import { type Deadlines, deadlineOffsets, type TimelineEntry } from './outcome';
import { ELAPSE } from './system-definition';
import type { ActionSpec } from './target';

export type Observation = Readonly<Record<string, unknown>>;

const COUNT_BUCKETS = [0, 1, 2, 5, 10, 25, 100] as const;
const LABEL = /^[a-z][a-z _-]{0,23}$/i;
const MEMBER_LIMIT = 24;
const DAY_MS = 86_400_000;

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

export function meetsFeature(action: string, fault: string): string {
  return `meets:${action}>${fault}`;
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

function strikesOf(
  fault: string,
  sites: readonly FaultSite[]
): readonly string[] {
  const features = [`watch:${fault}`];
  if (sites.length > 0) features.push(`site:${fault}`);
  if (sites.some((site) => site.fired)) features.push(`fired:${fault}`);
  for (const { phase, fired } of sites) {
    if (!phase) continue;
    features.push(`site:${fault}@${phase}`);
    if (fired) features.push(`fired:${fault}@${phase}`);
  }
  return features;
}

function siteFeatures(
  entry: TimelineEntry,
  actions: ReadonlyMap<string, ActionSpec>
) {
  const isWork = actions.get(entry.action)?.fault === null;
  return Object.entries(entry.sites ?? {})
    .filter(([name]) => Boolean(actions.get(name)?.fault))
    .flatMap(([name, sites]) => [
      ...strikesOf(name, sites),
      ...(isWork && sites.length > 0 ? [meetsFeature(entry.action, name)] : []),
    ]);
}

export function faultFeatures(
  timeline: readonly TimelineEntry[],
  actions: ReadonlyMap<string, ActionSpec>
): readonly string[] {
  const features: string[] = [];
  let previous = 'start';
  let active: string | null = null;
  for (const entry of timeline) {
    features.push(...siteFeatures(entry, actions));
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

const dayOf = (localMs: number): number => Math.floor(localMs / DAY_MS);

export function calendarFeatures(
  zone: TimeZone,
  from: number,
  to: number
): readonly string[] {
  const before = offsetMs(zone, from);
  const after = offsetMs(zone, to);
  const crossed = {
    'utc midnight': dayOf(from) !== dayOf(to),
    'local midnight': dayOf(from + before) !== dayOf(to + after),
    'clock change': before !== after,
  };
  return Object.entries(crossed).flatMap(([edge, isCrossed]) =>
    isCrossed ? [`crossed:${edge}`] : []
  );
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

export function deadlineFeatures(
  pending: readonly Deadlines[],
  timeline: readonly TimelineEntry[]
): string[] {
  const features: string[] = [];
  for (const { at, delaysMs } of pending) {
    const entry = timeline[at];
    if (entry?.action !== ELAPSE) continue;
    const ms = entry.toMs - entry.fromMs;
    for (const delay of delaysMs) {
      if (!deadlineOffsets(delay).includes(ms)) continue;
      const side = ms === delay ? 'at' : ms < delay ? 'before' : 'after';
      features.push(`deadline:${side}>${timeline[at + 1]?.action ?? 'settle'}`);
    }
  }
  return features;
}
