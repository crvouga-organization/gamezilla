// @io-wall-ok filesystem
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { packageSpecInventory } from '@product/test-world-harness/replay-plans';
import type { Part, SpecUnit } from '@product/test-world-harness/spec-parts';
import { partsOf } from '@product/test-world-harness/spec-parts';
import {
  packageSpecManifest,
  packageSpecs,
  specWorkers,
} from '@product/test-world-harness/spec-sources';
import type { NightlyShard } from './nightly-shard';

export type StackRun = {
  readonly dir: string;
  readonly part: Part | null;
  readonly seconds: number;
};

export type StackPackage = {
  readonly dir: string;
  readonly workers: number;
  readonly secondsPerWeight: number;
  readonly partsAt: (count: number) => readonly (readonly SpecUnit[])[];
  readonly codeTests: boolean;
};

export type StackPlan = {
  readonly shards: readonly (readonly StackRun[])[];
  readonly loads: readonly number[];
};

export const STACK_WORKERS = 2;
export const RUN_OVERHEAD_SECONDS = 30;
export const SHARD_SECONDS = 1440;
const UNMEASURED_SECONDS_PER_WEIGHT = 120;

const STACK_SECONDS_PER_WEIGHT: Readonly<Record<string, number>> = {
  'apps/stack': 60,
  'product/games/battleship/battleship-harness': 75,
  'product/billing/billing-harness': 30,
  'product/games/chess/chess-root-harness': 40,
  'product/games/connect-four/connect-four-harness': 235,
  'product/friends/friends-harness': 50,
  'product/play/game-puzzle-harness': 1.5,
  'product/game-catalog/game-plugins-harness': 61,
  'product/games/hearts/hearts-harness': 120,
  'product/games/light-cycles/light-cycles-harness': 45,
  'product/games/numberlink/numberlink-harness': 0.5,
  'product/observatory/observatory-harness': 11,
  'product/games/pong/pong-harness': 15,
  'product/profile/profile-harness': 18,
  'product/games/quoridor/quoridor-harness': 110,
  'product/app-shell/app-shell-harness': 22,
  'product/games/sokoban/sokoban-harness': 0.5,
  'product/synthetic-population/synthetic-population-harness': 7,
  'product/games/word-tiles/word-tiles-harness': 0.5,
  'platform/sign-in/sign-in-harness': 0.5,
  'product/games/chess/chess-board-harness': 1,
  'platform/db/db-indexes-harness': 0.5,
  'product/feedback/feedback-harness': 0.5,
  'platform/matchmaking/matchmaking-harness': 0.6,
  'platform/room/room-harness': 0.5,
  'platform/sync-engine/sync-engine-harness': 2.6,
};

export function readStackPackages(
  repoRoot: string,
  dirs: readonly string[]
): readonly StackPackage[] {
  return dirs.map((dir) => {
    const packageDir = join(repoRoot, dir);
    const inventory = packageSpecInventory(
      packageDir,
      packageSpecs(packageDir, repoRoot)
    );
    return {
      dir,
      workers: specWorkers(
        { HARNESS_MODE: 'stack' },
        packageSpecManifest(packageDir),
        STACK_WORKERS
      ),
      secondsPerWeight:
        STACK_SECONDS_PER_WEIGHT[dir] ?? UNMEASURED_SECONDS_PER_WEIGHT,
      partsAt: (count) => partsOf(inventory(count), count),
      codeTests: existsSync(join(packageDir, 'tests/harness')),
    };
  });
}

function weightOf(units: readonly SpecUnit[]): number {
  return units.reduce((sum, unit) => sum + unit.weight, 0);
}

function partSeconds(pkg: StackPackage, units: readonly SpecUnit[]): number {
  const longest = Math.max(0, ...units.map((unit) => unit.weight));
  const work = Math.max(longest, weightOf(units) / pkg.workers);
  return Math.ceil(RUN_OVERHEAD_SECONDS + work * pkg.secondsPerWeight);
}

function runsAt(pkg: StackPackage, count: number): readonly StackRun[] {
  if (count === 1) {
    const units = pkg.partsAt(1)[0] ?? [];
    return [{ dir: pkg.dir, part: null, seconds: partSeconds(pkg, units) }];
  }
  return pkg.partsAt(count).flatMap((units, index) => {
    if (units.length === 0 && !(index === 0 && pkg.codeTests)) return [];
    const part = { index, count };
    return [{ dir: pkg.dir, part, seconds: partSeconds(pkg, units) }];
  });
}

function longestRun(runs: readonly StackRun[]): number {
  return Math.max(0, ...runs.map((run) => run.seconds));
}

export function packageRuns(pkg: StackPackage): readonly StackRun[] {
  const whole = pkg.partsAt(1)[0] ?? [];
  const units = Math.max(1, whole.length);
  const work = partSeconds(pkg, whole) - RUN_OVERHEAD_SECONDS;
  let best = runsAt(pkg, 1);
  const first = Math.min(units, Math.max(2, Math.ceil(work / SHARD_SECONDS)));
  for (
    let count = first;
    longestRun(best) > SHARD_SECONDS && count <= units;
    count++
  ) {
    const runs = runsAt(pkg, count);
    if (longestRun(runs) < longestRun(best)) best = runs;
  }
  return best;
}

function byCost(a: StackRun, b: StackRun): number {
  return (
    b.seconds - a.seconds ||
    a.dir.localeCompare(b.dir, 'en') ||
    (a.part?.index ?? 0) - (b.part?.index ?? 0)
  );
}

export function stackRuns(
  packages: readonly StackPackage[]
): readonly StackRun[] {
  return packages.flatMap(packageRuns).sort(byCost);
}

export function planStackShards(
  runs: readonly StackRun[],
  count: number
): StackPlan {
  if (!Number.isSafeInteger(count) || count < 1)
    throw new Error('A stack plan needs at least one partition');
  const bins: { runs: StackRun[]; seconds: number }[] = Array.from(
    { length: count },
    () => ({ runs: [], seconds: 0 })
  );
  for (const run of [...runs].sort(byCost)) {
    const lightest = bins.reduce((least, bin) =>
      bin.seconds < least.seconds ? bin : least
    );
    lightest.runs.push(run);
    lightest.seconds += run.seconds;
  }
  return {
    shards: bins.map((bin) => bin.runs),
    loads: bins.map((bin) => bin.seconds),
  };
}

export function partitionCount(runs: readonly StackRun[]): number {
  const total = runs.reduce((sum, run) => sum + run.seconds, 0);
  const initial = Math.max(
    1,
    Math.min(runs.length, Math.ceil(total / SHARD_SECONDS))
  );
  for (let count = initial; count < runs.length; count++) {
    if (Math.max(...planStackShards(runs, count).loads) <= SHARD_SECONDS)
      return count;
  }
  return Math.max(initial, runs.length);
}

export function rotatedPartition(
  slot: { readonly index: number; readonly count: number },
  night: number,
  partitions: number
): number | null {
  if (slot.index >= partitions) return null;
  return (night * slot.count + slot.index) % partitions;
}

export type PartitionChoice =
  | { readonly kind: 'whole' }
  | { readonly kind: 'idle' }
  | {
      readonly kind: 'partition';
      readonly index: number;
      readonly night: number | null;
    };

function namedPartition(named: string, partitions: number): PartitionChoice {
  const index = Number(named) - 1;
  if (!(Number.isSafeInteger(index) && index >= 0 && index < partitions))
    throw new Error(
      `BROWSER_PARTITION=${named} is not one of the ${String(partitions)} browser partitions`
    );
  return { kind: 'partition', index, night: null };
}

function nightlyPartition(
  slot: NightlyShard,
  day: string,
  partitions: number
): PartitionChoice {
  const night = Number(day);
  if (day === '' || !Number.isSafeInteger(night) || night < 0)
    throw new Error(
      `A nightly browser runner needs NIGHTLY_NIGHT, the run's UTC day, to take its turn; got "${day}"`
    );
  const index = rotatedPartition(slot, night, partitions);
  return index === null
    ? { kind: 'idle' }
    : { kind: 'partition', index, night };
}

export function choosePartition(
  input: {
    readonly slot: NightlyShard;
    readonly night: string | undefined;
    readonly partition: string | undefined;
  },
  partitions: number
): PartitionChoice {
  const named = input.partition?.trim() ?? '';
  if (named !== '') return namedPartition(named, partitions);
  const day = input.night?.trim() ?? '';
  if (day === '' && input.slot.count === 1) return { kind: 'whole' };
  return nightlyPartition(input.slot, day, partitions);
}

export function runArgs(run: StackRun): readonly string[] {
  return run.part === null
    ? []
    : ['--part', `${String(run.part.index)}/${String(run.part.count)}`];
}
