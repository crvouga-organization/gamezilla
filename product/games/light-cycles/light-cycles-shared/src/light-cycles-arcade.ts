import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import * as z from 'zod';
import type { LightCyclesMoveOutcome } from './light-cycles-collision';
import { courseLayout, inStorm, stepDestination } from './light-cycles-course';
import {
  type LightCyclesCell,
  leftOf,
  rightOf,
  stepCell,
} from './light-cycles-heading';
import { lightCyclesStarts } from './light-cycles-spawns';
import {
  cellIndex,
  EMPTY_CELL,
  patchTrails,
  type LightCyclesRider as Rider,
  type LightCyclesState as State,
  type TrailChange,
  trailMark,
} from './light-cycles-state';

const powers = ['phase', 'cut', 'shield', 'ghost', 'emp', 'overdrive'] as const;
type Power = (typeof powers)[number];
const counter = z.number().int().nonnegative().max(1000000);
export const driveSchema = z.strictObject({
  energy: counter.max(10),
  command: z.enum(['boost', 'brake', 'idle']),
  power: z.enum(['phase', 'cut', 'shield', 'ghost', 'overdrive', 'none']),
  duration: counter.max(12),
  slow: counter.max(6),
  used: counter,
  ticks: counter,
  cutoffs: counter,
});
export type Drive = z.infer<typeof driveSchema>;
export const initialDrive: Drive = {
  energy: 10,
  command: 'idle',
  power: 'none',
  duration: 0,
  slow: 0,
  used: 0,
  ticks: 0,
  cutoffs: 0,
};
type Pickup = LightCyclesCell & { power: Power };

export function pickups(state: State): Pickup[] {
  if (!state.powers || state.phase !== 'running') return [];
  const pads: Pickup[] = [];
  const layout = courseLayout(state);
  const period = state.powers === 'overdrive' ? 90 : 180;
  assert.positiveInteger(
    period,
    'arcade power pickup period must be a positive integer'
  );
  assert.positiveInteger(
    powers.length,
    'arcade power catalog must be non-empty'
  );
  const wave = Math.floor(state.phaseTick / period);
  const starts = lightCyclesStarts(state);
  const sites = [
    ...starts.map((start) => {
      let cell: LightCyclesCell = start;
      for (let i = 0; i < 5; i++) cell = stepCell(cell, start.heading);
      return cell;
    }),
    { x: Math.floor(state.width / 2), y: Math.floor(state.height / 2) - 3 },
    { x: Math.floor(state.width / 2) - 1, y: Math.floor(state.height / 2) + 2 },
  ];
  for (const [i, site] of sites.entries()) {
    const index = cellIndex(state, site.x, site.y);
    if (
      state.trails[index] !== '.' ||
      inStorm(state, site) ||
      layout?.solid.has(index) ||
      layout?.portalExits.has(index)
    )
      continue;
    pads.push({
      ...site,
      power: present(
        powers[(i + wave + state.round - 1) % powers.length],
        'power'
      ),
    });
  }
  return pads;
}

export function grinding(state: State, rider: Rider) {
  return [leftOf(rider.heading), rightOf(rider.heading)].some((heading) => {
    const cell = stepDestination(state, rider, heading);
    if (
      cell.x < 0 ||
      cell.y < 0 ||
      cell.x >= state.width ||
      cell.y >= state.height
    )
      return true;
    const index = cellIndex(state, cell.x, cell.y);
    return state.trails[index] !== '.' || courseLayout(state)?.solid.has(index);
  });
}
function driveFor(state: State, rider: Rider) {
  const d = rider.drive ?? initialDrive;
  const cost = d.command === 'boost' ? 4 : 3;
  const command = d.energy >= cost ? d.command : 'idle';
  const recharge = grinding(state, rider) ? 2 : 1;
  return {
    ...d,
    command,
    energy:
      command === 'idle' ? Math.min(10, d.energy + recharge) : d.energy - cost,
    ticks: state.phaseTick,
  };
}
export function prepareDrive(state: State, rider: Rider) {
  return state.powers && rider.alive
    ? { ...rider, drive: driveFor(state, rider) }
    : rider;
}
export function resting(rider: Rider) {
  const d = rider.drive;
  return (
    d !== undefined &&
    (d.command === 'brake' || (d.slow > 0 && d.slow % 2 === 0))
  );
}
export function finishDrive(state: State): State {
  if (!state.powers) return state;
  return {
    ...state,
    riders: state.riders.map((r): Rider => {
      const d = r.drive;
      if (!d) return r;
      const duration = Math.max(0, d.duration - 1);
      return {
        ...r,
        drive: {
          ...d,
          command: 'idle',
          slow: Math.max(0, d.slow - 1),
          duration,
          power: d.duration === 1 ? 'none' : d.power,
        },
      };
    }),
  };
}

function erase(state: State, removed: Set<number>) {
  if (!removed.size) return state;
  const changes: TrailChange[] = [];
  for (const r of state.riders) removed.delete(cellIndex(state, r.x, r.y));
  for (const at of removed)
    if (state.trails[at] !== EMPTY_CELL) changes.push({ at, mark: EMPTY_CELL });
  const tails = state.tails?.map((t) =>
    t.filter((index) => !removed.has(index))
  );
  return {
    ...state,
    trails: patchTrails(state.trails, changes),
    ...(tails ? { tails } : {}),
  };
}

function cut(state: State, r: Rider, removed: Set<number>) {
  const own = trailMark(r.seat);
  for (
    let y = Math.max(0, r.y - 3);
    y <= Math.min(state.height - 1, r.y + 3);
    y++
  )
    for (
      let x = Math.max(0, r.x - 3);
      x <= Math.min(state.width - 1, r.x + 3);
      x++
    ) {
      const index = cellIndex(state, x, y);
      if (state.trails[index] !== own) removed.add(index);
    }
}

function collect(d: Drive, power: Power): Drive {
  const used = d.used + 1;
  if (power === 'emp') return { ...d, used };
  const duration = power === 'ghost' || power === 'overdrive' ? 12 : 0;
  return { ...d, used, power, duration };
}
function impact(
  state: State,
  r: Rider,
  outcome: LightCyclesMoveOutcome,
  removed: Set<number>
): Rider {
  const d = r.drive;
  if (
    !d ||
    !outcome.crash ||
    outcome.crash === 'contested' ||
    inStorm(state, r)
  )
    return r;
  if (d.power === 'shield')
    return {
      ...r,
      alive: true,
      drive: { ...d, command: 'idle', power: 'none' },
    };
  if (d.power !== 'cut' || outcome.crash !== 'trail') return r;
  cut(state, r, removed);
  return { ...r, alive: true, drive: { ...d, command: 'idle', power: 'none' } };
}
export function arcadeEffects(
  before: State,
  after: State,
  outcomes: readonly LightCyclesMoveOutcome[]
): State {
  if (!before.powers) return after;
  const pads = pickups(before);
  const removed = new Set<number>();
  const emp = new Set<string>();
  const riders = after.riders.map((r, i): Rider => {
    const old = present(before.riders[i], 'previous rider');
    const outcome = outcomes.find((o) => o.seat === r.seat);
    if (!outcome || !old.drive) return r;
    if (outcome.crash)
      return impact(before, { ...r, drive: old.drive }, outcome, removed);
    if (old.drive.power === 'ghost' && old.drive.duration % 2 === 0)
      removed.add(cellIndex(before, old.x, old.y));
    const pad = pads.find((p) => p.x === r.x && p.y === r.y);
    if (!pad) return r;
    if (pad.power === 'emp') emp.add(r.seat);
    return { ...r, drive: collect(old.drive, pad.power) };
  });
  const crashes = after.crashes.filter(
    (c) => !riders.some((r) => r.seat === c.seat && r.alive)
  );
  const credited = attribute(
    before,
    { ...after, riders, crashes },
    outcomes,
    emp
  );
  return erase({ ...after, riders: credited, crashes }, removed);
}

export function jump(state: State, rider: Rider) {
  if (rider.drive?.power !== 'phase') return false;
  const cell = stepDestination(state, rider, rider.heading);
  if (
    cell.x < 0 ||
    cell.y < 0 ||
    cell.x >= state.width ||
    cell.y >= state.height ||
    inStorm(state, cell)
  )
    return false;
  return (
    state.trails[cellIndex(state, cell.x, cell.y)] !== '.' &&
    !state.riders.some((r) => r.alive && r.x === cell.x && r.y === cell.y)
  );
}
function attribute(
  before: State,
  after: State,
  outcomes: readonly LightCyclesMoveOutcome[],
  emp: ReadonlySet<string>
) {
  const { riders, crashes } = after;
  return riders.map((r): Rider => {
    if (!r.drive) return r;
    const kills = outcomes.filter(
      (o) =>
        o.crash === 'trail' &&
        o.seat !== r.seat &&
        crashes.some((c) => c.seat === o.seat) &&
        before.trails[cellIndex(before, o.x, o.y)] === trailMark(r.seat)
    ).length;
    const slow = emp.size && !emp.has(r.seat) ? 6 : r.drive.slow;
    return {
      ...r,
      drive: { ...r.drive, slow, cutoffs: r.drive.cutoffs + kills },
    };
  });
}
