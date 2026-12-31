import type { TimeZone } from '@platform/clock-shared/time-zones';
import { offsetMs, TIME_ZONES } from '@platform/clock-shared/time-zones';
import type { StartRange } from '@platform/deterministic-scenario-shared/target';
import { ANY_START } from '@platform/deterministic-scenario-shared/target';
import type { Moment } from '@platform/test-runtime-shared/runtime-types';
import type { Arbitrary } from 'fast-check';
import fc from 'fast-check';

type Edge = (zone: TimeZone, instant: number) => number;

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const EVENING_MS = 3 * HOUR_MS;
const SCAN_MS = 14 * DAY_MS;
const SCAN_HALVINGS = Math.ceil(Math.log2(SCAN_MS / MINUTE_MS));
const LONGEST_LEAD_MS = 2 * HOUR_MS;
const NOTCHES = 1_000;

const changes = new Map<TimeZone, readonly number[]>();

function changeWithinScan(zone: TimeZone, from: number): number {
  const before = offsetMs(zone, from);
  let low = from / MINUTE_MS;
  let high = low + SCAN_MS / MINUTE_MS;
  for (let halving = 0; halving < SCAN_HALVINGS; halving += 1) {
    const middle = Math.floor((low + high) / 2);
    if (offsetMs(zone, middle * MINUTE_MS) === before) low = middle;
    else high = middle;
  }
  return high * MINUTE_MS;
}

export function clockChanges(zone: TimeZone): readonly number[] {
  const known = changes.get(zone);
  if (known !== undefined) return known;
  const { firstMs, lastMs } = ANY_START;
  const found: number[] = [];
  for (let scan = 0; scan < (lastMs - firstMs) / SCAN_MS; scan += 1) {
    const from = firstMs + scan * SCAN_MS;
    if (offsetMs(zone, from) !== offsetMs(zone, from + SCAN_MS))
      found.push(changeWithinScan(zone, from));
  }
  changes.set(zone, found);
  return found;
}

export function localMidnight(zone: TimeZone, utcMidnight: number): number {
  const evening = utcMidnight - offsetMs(zone, utcMidnight) - EVENING_MS;
  return utcMidnight - offsetMs(zone, evening);
}

const utcMidnight: Edge = (_zone, instant) =>
  Math.ceil(instant / DAY_MS) * DAY_MS;

const monthStart: Edge = (_zone, instant) => {
  const day = new Date(instant);
  return Date.UTC(day.getUTCFullYear(), day.getUTCMonth() + 1, 1);
};

const EDGES: readonly Edge[] = [
  utcMidnight,
  (zone, instant) => localMidnight(zone, utcMidnight(zone, instant)),
  monthStart,
  (zone, instant) => localMidnight(zone, monthStart(zone, instant)),
  (zone, instant) =>
    clockChanges(zone).find((change) => change >= instant) ??
    utcMidnight(zone, instant),
];

const ZONE = fc.constantFrom(...TIME_ZONES);

const shortOrLong = (longestMs: number): Arbitrary<number> =>
  fc
    .nat({ max: NOTCHES })
    .map((notch) =>
      Math.round(Math.expm1((Math.log1p(longestMs) * notch) / NOTCHES))
    );

const LEAD = shortOrLong(LONGEST_LEAD_MS);

function instantsWithin({
  firstMs,
  lastMs,
  mostly = 'anywhere',
}: StartRange): Arbitrary<number> {
  const anywhere = fc.integer({ min: firstMs, max: lastMs });
  if (mostly === 'anywhere') return anywhere;
  return fc.oneof(
    {
      weight: 3,
      arbitrary: shortOrLong(lastMs - firstMs).map((after) => firstMs + after),
    },
    { weight: 1, arbitrary: anywhere }
  );
}

export function momentsWithin(starts: StartRange): Arbitrary<Moment> {
  const { firstMs, lastMs } = starts;
  const instants = instantsWithin(starts);
  const within = (instant: number) =>
    Math.min(Math.max(instant, firstMs), lastMs);
  return fc.noShrink(
    fc.oneof(
      {
        weight: 4,
        arbitrary: fc
          .tuple(ZONE, fc.constantFrom(...EDGES), instants, LEAD)
          .map(([zone, edge, instant, lead]) => ({
            zone,
            startsAt: within(edge(zone, instant) - lead),
          })),
      },
      {
        weight: 1,
        arbitrary: fc.record({ zone: ZONE, startsAt: instants }),
      }
    )
  );
}
