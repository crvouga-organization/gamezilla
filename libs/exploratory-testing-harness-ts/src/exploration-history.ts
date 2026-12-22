import * as z from 'zod';
import type { Generation, Period, Volume } from './generation';
import { addVolumes, GENERATION, NO_VOLUME, PERIOD } from './generation';

const HOUR_MS = 3_600_000;
const WINDOW_MS = 48 * HOUR_MS;
const RECENT_LIMIT = 150;
const DAY_LIMIT = 400;
const MONTH_LIMIT = 240;

export const HISTORY = z.object({
  since: z.iso.datetime(),
  recent: z.array(GENERATION),
  days: z.array(PERIOD),
  months: z.array(PERIOD),
});

export type ExplorationHistory = z.infer<typeof HISTORY>;

function added(
  periods: readonly Period[],
  period: string,
  { volume }: Generation,
  limit: number
): Period[] {
  const current = periods.find((known) => known.period === period);
  const next: Period = {
    period,
    generations: (current?.generations ?? 0) + 1,
    volume: addVolumes(current?.volume ?? NO_VOLUME, volume),
  };
  return [...periods.filter((known) => known.period !== period), next]
    .sort((left, right) => (left.period < right.period ? -1 : 1))
    .slice(-limit);
}

export function withGeneration(
  history: ExplorationHistory | null,
  generation: Generation
): ExplorationHistory {
  const day = generation.startedAt.slice(0, 10);
  return {
    since: history?.since ?? generation.startedAt,
    recent: [...(history?.recent ?? []), generation].slice(-RECENT_LIMIT),
    days: added(history?.days ?? [], day, generation, DAY_LIMIT),
    months: added(
      history?.months ?? [],
      day.slice(0, 7),
      generation,
      MONTH_LIMIT
    ),
  };
}

export type ExplorationEfficiency = {
  readonly from: string;
  readonly uptime: number;
  readonly runnerHours: number;
  readonly lanesPerRunner: number;
  readonly timeInScenarios: number;
  readonly statesPerRunnerHour: number;
  readonly transitionsPerRunnerHour: number;
  readonly runners: number;
  readonly stoppedEarly: number;
  readonly lostRunners: number;
};

type Span = readonly [from: number, to: number];

function timeCovered(spans: readonly Span[]): number {
  let covered = 0;
  let until = Number.NEGATIVE_INFINITY;
  for (const [from, to] of spans.toSorted(([left], [right]) => left - right)) {
    covered += Math.max(0, to - Math.max(from, until));
    until = Math.max(until, to);
  }
  return covered;
}

function share(part: number, whole: number): number {
  return whole <= 0 ? 0 : part / whole;
}

function total(
  generations: readonly Generation[],
  amount: (generation: Generation) => number
): number {
  return generations.reduce((sum, generation) => sum + amount(generation), 0);
}

export function explorationEfficiency(
  { recent }: ExplorationHistory,
  now: number
): ExplorationEfficiency | null {
  const within = recent.filter(
    ({ endedAt }) => Date.parse(endedAt) > now - WINDOW_MS
  );
  const [first] = within;
  if (first === undefined) return null;
  const from = Math.max(Date.parse(first.startedAt), now - WINDOW_MS);
  const spans = within.map(
    ({ startedAt, endedAt }): Span => [
      Math.max(from, Date.parse(startedAt)),
      Math.min(now, Date.parse(endedAt)),
    ]
  );
  const { runnerMs, laneMs, scenarioMs } = within
    .map(({ volume }) => volume)
    .reduce(addVolumes, NO_VOLUME);
  const runnerHours = runnerMs / HOUR_MS;
  const reached = (kind: 'state' | 'edge'): number =>
    share(
      total(within, ({ coverage }) => coverage[kind] ?? 0),
      runnerHours
    );
  return {
    from: new Date(from).toISOString(),
    uptime: share(timeCovered(spans), now - from),
    runnerHours,
    lanesPerRunner: share(laneMs, runnerMs),
    timeInScenarios: share(scenarioMs, laneMs),
    statesPerRunnerHour: reached('state'),
    transitionsPerRunnerHour: reached('edge'),
    runners: total(within, ({ runners }) => runners),
    stoppedEarly: total(within, ({ yielded }) => yielded),
    lostRunners: total(within, ({ lostRunners }) => lostRunners),
  };
}

export function exploredVolume({ months }: ExplorationHistory): Volume {
  return months.map(({ volume }) => volume).reduce(addVolumes, NO_VOLUME);
}
