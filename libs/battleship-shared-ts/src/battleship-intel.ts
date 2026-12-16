import {
  CELLS,
  offsetCell,
  SHIPS,
  type Ship,
  type ShipId,
  shipLength,
} from './battleship-board';
import {
  ORIENTATIONS,
  type PlacedShip,
  placementCells,
} from './battleship-fleet';
import {
  type BattleshipPosition,
  type Shot,
  untargetedCells,
} from './battleship-position';

export type ShotIntel = {
  readonly legal: readonly string[];
  readonly targeted: ReadonlySet<string>;
  readonly misses: ReadonlySet<string>;
  readonly attributed: ReadonlySet<string>;
  readonly unresolved: readonly string[];
  readonly afloat: readonly Ship[];
};

type SunkEntry = {
  readonly ship: ShipId;
  readonly cell: string;
  readonly index: number;
  readonly preset?: readonly string[] | undefined;
  readonly candidates: readonly (readonly string[])[];
};

type AssignmentFrame = {
  readonly depth: number;
  readonly chosen: ReadonlyMap<ShipId, readonly string[]>;
  readonly covered: ReadonlySet<string>;
};

const MAX_ASSIGNMENT_STEPS = 1200;
const MAX_ASSIGNMENTS = 32;

function shipCandidates(
  ship: ShipId,
  sinkCell: string,
  hits: ReadonlySet<string>,
  otherSinks: ReadonlySet<string>
): readonly (readonly string[])[] {
  const length = shipLength(ship);
  const found: (readonly string[])[] = [];
  for (const orientation of ORIENTATIONS) {
    const delta = orientation === 'h' ? { dc: 1, dr: 0 } : { dc: 0, dr: 1 };
    for (let before = 0; before < length; before += 1) {
      const bow = offsetCell(sinkCell, delta, -before);
      const cells =
        bow === null ? null : placementCells({ bow, orientation }, length);
      if (
        cells !== null &&
        cells.every((cell) => hits.has(cell) && !otherSinks.has(cell))
      )
        found.push(cells);
    }
  }
  return found;
}

function collectSunkEntries(shots: readonly Shot[]): readonly SunkEntry[] {
  const sinkCells = new Set<string>();
  for (const shot of shots) {
    if (shot.ship !== undefined) sinkCells.add(shot.cell);
  }
  const hits = new Set<string>();
  const entries: SunkEntry[] = [];
  for (const [index, shot] of shots.entries()) {
    if (shot.outcome === 'miss') continue;
    hits.add(shot.cell);
    const ship = shot.ship;
    if (ship === undefined) continue;
    const otherSinks = new Set(sinkCells);
    otherSinks.delete(shot.cell);
    const candidates =
      shot.cells !== undefined
        ? [shot.cells]
        : shipCandidates(ship, shot.cell, hits, otherSinks);
    entries.push({
      ship,
      cell: shot.cell,
      index,
      preset: shot.cells,
      candidates,
    });
  }
  return entries;
}

function pushCandidateFrames(
  stack: AssignmentFrame[],
  frame: AssignmentFrame,
  entry: SunkEntry
): void {
  for (let i = entry.candidates.length - 1; i >= 0; i -= 1) {
    const cells = entry.candidates[i];
    if (cells === undefined || cells.some((c) => frame.covered.has(c)))
      continue;
    const chosen = new Map(frame.chosen);
    chosen.set(entry.ship, cells);
    const covered = new Set(frame.covered);
    for (const c of cells) covered.add(c);
    stack.push({ depth: frame.depth + 1, chosen, covered });
  }
}

function searchSunkAssignments(
  entries: readonly SunkEntry[]
): readonly ReadonlyMap<ShipId, readonly string[]>[] {
  const ordered = [...entries].sort(
    (a, b) => a.candidates.length - b.candidates.length || a.index - b.index
  );
  const solutions: ReadonlyMap<ShipId, readonly string[]>[] = [];
  const stack: AssignmentFrame[] = [
    {
      depth: 0,
      chosen: new Map<ShipId, readonly string[]>(),
      covered: new Set(),
    },
  ];
  for (let steps = 0; steps < MAX_ASSIGNMENT_STEPS; steps += 1) {
    const frame = stack.pop();
    if (frame === undefined) break;
    if (frame.depth === ordered.length) {
      solutions.push(frame.chosen);
      if (solutions.length >= MAX_ASSIGNMENTS) break;
      continue;
    }
    const entry = ordered[frame.depth];
    if (entry !== undefined) pushCandidateFrames(stack, frame, entry);
  }
  return solutions;
}

function canPlaceAfloat(
  cell: string,
  length: number,
  blocked: ReadonlySet<string>
): boolean {
  for (const orientation of ORIENTATIONS) {
    const delta = orientation === 'h' ? { dc: 1, dr: 0 } : { dc: 0, dr: 1 };
    for (let before = 0; before < length; before += 1) {
      const bow = offsetCell(cell, delta, -before);
      const cells =
        bow === null ? null : placementCells({ bow, orientation }, length);
      if (cells !== null && cells.every((at) => !blocked.has(at))) return true;
    }
  }
  return false;
}

function hasCollinearHit(
  cell: string,
  leftoverSet: ReadonlySet<string>
): boolean {
  return ORIENTATIONS.some((orientation) => {
    const delta = orientation === 'h' ? { dc: 1, dr: 0 } : { dc: 0, dr: 1 };
    const forward = offsetCell(cell, delta, 1);
    const backward = offsetCell(cell, delta, -1);
    return (
      (forward !== null && leftoverSet.has(forward)) ||
      (backward !== null && leftoverSet.has(backward))
    );
  });
}

function scoreAssignment(
  assignment: ReadonlyMap<ShipId, readonly string[]>,
  allHits: ReadonlySet<string>,
  misses: ReadonlySet<string>
): number {
  const covered = new Set([...assignment.values()].flat());
  const blocked = new Set([...misses, ...covered]);
  const afloatLengths = [
    ...new Set(
      SHIPS.filter((ship) => !assignment.has(ship.id)).map((s) => s.length)
    ),
  ];
  const leftover = [...allHits].filter((cell) => !covered.has(cell));
  const leftoverSet = new Set(leftover);
  let orphans = 0;
  let aligned = 0;
  for (const cell of leftover) {
    if (!afloatLengths.some((len) => canPlaceAfloat(cell, len, blocked)))
      orphans += 1;
    if (hasCollinearHit(cell, leftoverSet)) aligned += 1;
  }
  return -orphans * 1000 + aligned;
}

function greedySunkFallback(
  entries: readonly SunkEntry[]
): ReadonlyMap<ShipId, readonly string[]> {
  const attributed = new Set<string>();
  const sunk = new Map<ShipId, readonly string[]>();
  for (const entry of entries) {
    const picked = entry.preset ??
      entry.candidates.find((cells) =>
        cells.every((cell) => !attributed.has(cell))
      ) ?? [entry.cell];
    for (const cell of picked) attributed.add(cell);
    sunk.set(entry.ship, picked);
  }
  return sunk;
}

function pickBestSunkSolution(
  solutions: readonly ReadonlyMap<ShipId, readonly string[]>[],
  shots: readonly Shot[]
): ReadonlyMap<ShipId, readonly string[]> {
  const first = solutions[0];
  if (first === undefined) return new Map<ShipId, readonly string[]>();
  if (solutions.length === 1) return first;
  const allHits = new Set(
    shots.filter((shot) => shot.outcome !== 'miss').map((shot) => shot.cell)
  );
  const misses = new Set(
    shots.filter((shot) => shot.outcome === 'miss').map((shot) => shot.cell)
  );
  let best = first;
  let bestScore = -Infinity;
  for (const solution of solutions) {
    const score = scoreAssignment(solution, allHits, misses);
    if (score > bestScore) {
      bestScore = score;
      best = solution;
    }
  }
  return best;
}

export function sunkShipCells(
  shots: readonly Shot[]
): ReadonlyMap<ShipId, readonly string[]> {
  const entries = collectSunkEntries(shots);
  if (entries.length === 0) return new Map<ShipId, readonly string[]>();
  const single = entries.length === 1 ? entries[0] : undefined;
  if (single !== undefined && single.candidates.length === 1) {
    return new Map([[single.ship, single.candidates[0] ?? [single.cell]]]);
  }
  const solutions = searchSunkAssignments(entries);
  if (solutions.length === 0) return greedySunkFallback(entries);
  return pickBestSunkSolution(solutions, shots);
}

export function shotIntel(battle: BattleshipPosition): ShotIntel {
  const shots = battle.shots[battle.turn];
  const sunk = sunkShipCells(shots);
  const attributed = new Set([...sunk.values()].flat());
  return {
    legal: untargetedCells(battle),
    targeted: new Set(shots.map((shot) => shot.cell)),
    misses: new Set(
      shots.filter((shot) => shot.outcome === 'miss').map((shot) => shot.cell)
    ),
    attributed,
    unresolved: shots
      .filter((shot) => shot.outcome !== 'miss' && !attributed.has(shot.cell))
      .map((shot) => shot.cell),
    afloat: SHIPS.filter((ship) => !sunk.has(ship.id)),
  };
}

export function minimumRemainingLength(intel: ShotIntel): number {
  return intel.afloat.length === 0
    ? 2
    : Math.min(...intel.afloat.map((ship) => ship.length));
}

function placedFromSunk(
  sunk: ReadonlyMap<ShipId, readonly string[]>
): readonly PlacedShip[] {
  return [...sunk.entries()].map(([ship, cells]) => {
    const sorted = [...cells].sort(
      (a, b) => CELLS.indexOf(a) - CELLS.indexOf(b)
    );
    const orientation =
      sorted.length > 1 && sorted[0]?.slice(1) === sorted[1]?.slice(1)
        ? 'h'
        : 'v';
    return {
      ship,
      length: shipLength(ship),
      bow: sorted[0] ?? 'a1',
      orientation,
      cells: sorted,
    };
  });
}

export function consistentFleet(
  shots: readonly Shot[],
  random: () => number
): readonly PlacedShip[] | null {
  const sunk = sunkShipCells(shots);
  const misses = new Set(
    shots.filter((s) => s.outcome === 'miss').map((s) => s.cell)
  );
  const hits = new Set(
    shots.filter((s) => s.outcome !== 'miss').map((s) => s.cell)
  );
  const attributed = new Set([...sunk.values()].flat());
  const unresolved = [...hits].filter((c) => !attributed.has(c));
  const afloat = SHIPS.filter((ship) => !sunk.has(ship.id));
  const fixed = placedFromSunk(sunk);
  const blocked = new Set([...misses, ...attributed]);
  const solution = solveAfloatFleet(afloat, unresolved, blocked, random);
  if (solution === null) return null;
  const byId = new Map([...fixed, ...solution].map((s) => [s.ship, s]));
  return SHIPS.flatMap((ship) => {
    const entry = byId.get(ship.id);
    return entry ? [entry] : [];
  });
}

type FleetFrame = {
  readonly index: number;
  readonly placed: readonly PlacedShip[];
  readonly occupied: ReadonlySet<string>;
};

function pushFleetFrames(
  stack: FleetFrame[],
  frame: FleetFrame,
  options: readonly PlacedShip[],
  random: () => number
): void {
  if (options.length === 0) return;
  const offset = Math.floor(random() * options.length);
  for (let k = options.length - 1; k >= 0; k -= 1) {
    const option = options[(k + offset) % options.length];
    if (option === undefined) continue;
    const occupied = new Set(frame.occupied);
    for (const cell of option.cells) occupied.add(cell);
    stack.push({
      index: frame.index + 1,
      placed: [...frame.placed, option],
      occupied,
    });
  }
}

function solveAfloatFleet(
  afloat: readonly Ship[],
  unresolved: readonly string[],
  blocked: ReadonlySet<string>,
  random: () => number
): readonly PlacedShip[] | null {
  const unresolvedSet = new Set(unresolved);
  const stack: FleetFrame[] = [
    { index: 0, placed: [], occupied: new Set(blocked) },
  ];
  for (let steps = 0; steps < 2000; steps += 1) {
    const frame = stack.pop();
    if (frame === undefined) break;
    if (frame.index === afloat.length) {
      if (unresolved.every((hit) => frame.occupied.has(hit)))
        return frame.placed;
      continue;
    }
    const ship = afloat[frame.index];
    if (ship === undefined) continue;
    pushFleetFrames(
      stack,
      frame,
      openShipPlacements(ship, frame.occupied, unresolvedSet),
      random
    );
  }
  return null;
}

function openShipPlacements(
  ship: Ship,
  occupied: ReadonlySet<string>,
  unresolved: ReadonlySet<string>
): readonly PlacedShip[] {
  const withHit: PlacedShip[] = [];
  const openWater: PlacedShip[] = [];
  for (const bow of CELLS) {
    for (const orientation of ORIENTATIONS) {
      const cells = placementCells({ bow, orientation }, ship.length);
      if (cells === null || cells.some((c) => occupied.has(c))) continue;
      if (cells.every((c) => unresolved.has(c))) continue;
      const item: PlacedShip = {
        ship: ship.id,
        length: ship.length,
        bow,
        orientation,
        cells,
      };
      if (cells.some((c) => unresolved.has(c))) withHit.push(item);
      else openWater.push(item);
    }
  }
  return [...openWater, ...withHit];
}
