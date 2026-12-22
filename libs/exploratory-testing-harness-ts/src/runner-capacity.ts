import * as z from 'zod';

const RUNS = z.array(
  z.object({
    path: z.string(),
    status: z.string().nullable(),
    created_at: z.iso.datetime(),
  })
);

export type ObservedRun = z.infer<typeof RUNS>[number];

export type Capacity = {
  readonly shards: number;
  readonly why: string;
};

export const EXPLORATION_WORKFLOW = '.github/workflows/exploratory-testing.yml';
const MINUTE_MS = 60_000;
const PATIENCE_MS = MINUTE_MS;
const ABANDONED_MS = 60 * MINUTE_MS;
const BUSY_RUNS = 30;

export function readRuns(value: unknown): readonly ObservedRun[] {
  return RUNS.parse(value);
}

export function waitingRuns(
  runs: readonly ObservedRun[],
  now: number
): readonly ObservedRun[] {
  return runs.filter(({ path, status, created_at: createdAt }) => {
    const age = now - Date.parse(createdAt);
    return (
      status === 'queued' &&
      !path.startsWith(EXPLORATION_WORKFLOW) &&
      age > PATIENCE_MS &&
      age < ABANDONED_MS
    );
  });
}

export function capacityFor(
  runs: readonly ObservedRun[],
  now: number,
  maxShards: number
): Capacity {
  const waiting = waitingRuns(runs, now).length;
  const active = runs.filter(
    ({ path, status }) =>
      status === 'in_progress' && !path.startsWith(EXPLORATION_WORKFLOW)
  ).length;
  if (waiting > 2)
    return {
      shards: 0,
      why: `${String(waiting)} other runs have been waiting for a runner for over a minute`,
    };
  if (waiting > 0)
    return {
      shards: 1,
      why: `${String(waiting)} other runs are waiting for a runner`,
    };
  if (active > BUSY_RUNS)
    return {
      shards: Math.ceil(maxShards / 2),
      why: `${String(active)} other runs are active`,
    };
  return { shards: maxShards, why: 'no other run is waiting' };
}
