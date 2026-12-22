import * as z from 'zod';
import type { Generation, Period } from './generation';
import { addVolumes, GENERATION, NO_VOLUME, PERIOD } from './generation';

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
