import type { Warehouse } from './warehouse';
import { isStored, step, WAYS } from './warehouse';

export type Visit = {
  readonly warehouse: Warehouse;
  readonly moves: number;
  readonly before: Visit[];
  readonly walks: Visit[];
  readonly pushes: Visit[];
};

export type Survey = {
  readonly start: Visit;
  readonly visits: readonly Visit[];
  readonly finishing: ReadonlySet<Visit>;
  readonly fewestMoves: number | null;
  readonly fewestPushes: number | null;
};

function keyOf({ worker, crates }: Warehouse): string {
  return `${String(worker)}|${[...crates].sort((a, b) => a - b).join(',')}`;
}

function visited(warehouse: Warehouse, moves: number): Visit {
  return { warehouse, moves, before: [], walks: [], pushes: [] };
}

function reachable(start: Visit): readonly Visit[] {
  const known = new Map([[keyOf(start.warehouse), start]]);
  for (const visit of known.values())
    for (const way of WAYS) {
      const after = step(visit.warehouse, way);
      if (typeof after === 'string') continue;
      const key = keyOf(after.warehouse);
      const next = known.get(key) ?? visited(after.warehouse, visit.moves + 1);
      known.set(key, next);
      next.before.push(visit);
      (after.pushed ? visit.pushes : visit.walks).push(next);
    }
  return [...known.values()];
}

function closure(
  from: Iterable<Visit>,
  next: (visit: Visit) => readonly Visit[]
): Set<Visit> {
  const reached = new Set(from);
  for (const visit of reached)
    for (const other of next(visit)) reached.add(other);
  return reached;
}

function pushesNeeded(start: Visit, limit: number): number | null {
  const done = new Set<Visit>();
  let level = closure([start], ({ walks }) => walks);
  for (let pushes = 0; level.size > 0 && pushes <= limit; pushes += 1) {
    if ([...level].some(({ warehouse }) => isStored(warehouse))) return pushes;
    for (const visit of level) done.add(visit);
    const pushed = [...level].flatMap((visit) => visit.pushes);
    level = new Set(
      [...closure(pushed, ({ walks }) => walks)].filter(
        (visit) => !done.has(visit)
      )
    );
  }
  return null;
}

export function surveyed(warehouse: Warehouse): Survey {
  const start = visited(warehouse, 0);
  const visits = reachable(start);
  const stored = visits.filter((visit) => isStored(visit.warehouse));
  return {
    start,
    visits,
    finishing: closure(stored, ({ before }) => before),
    fewestMoves: stored[0]?.moves ?? null,
    fewestPushes: pushesNeeded(start, visits.length),
  };
}
