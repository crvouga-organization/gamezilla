import { posix } from 'node:path';
import type { Leftovers } from './leftovers';
import type { Problem } from './problems';
import {
  isWithin,
  type PathMove,
  type Registry,
  specMoves,
  workspaceMoves,
} from './registry';
import { isDirectory, parentDirectories, pathExists } from './repository';

export interface PlanInput {
  readonly registry: Registry;
  readonly tracked: ReadonlySet<string>;
  readonly untracked: readonly string[];
  readonly only: readonly string[];
  readonly purge: boolean;
}

export interface Inventory {
  readonly tracked: ReadonlySet<string>;
  readonly untracked: ReadonlySet<string>;
}

function repeated(values: readonly string[]): readonly Problem[] {
  const seen = new Set<string>();
  const problems: Problem[] = [];
  for (const value of values) {
    const key = value.toLowerCase();
    if (value === '' || seen.has(key))
      problems.push({
        kind: 'registry',
        message: `Collision or empty registry entry: ${value}`,
      });
    seen.add(key);
  }
  return problems;
}

function isUnsafe(path: string): boolean {
  return (
    path === '' ||
    posix.isAbsolute(path) ||
    /(^|\/)(\.\.?|\.git|)(\/|$)/.test(path) ||
    path.includes('\\')
  );
}

function registryProblems(input: PlanInput): readonly Problem[] {
  const { registry, only } = input;
  const workspaces = workspaceMoves(registry);
  const moves = [...workspaces, ...specMoves(registry)];
  const remove = registry.removeAfterMove ?? [];
  const paths = [...moves.flatMap(({ from, to }) => [from, to]), ...remove];
  return [
    ...repeated(workspaces.map((move) => move.oldName)),
    ...repeated(workspaces.map((move) => move.name)),
    ...repeated([...moves.map(({ from }) => from), ...remove]),
    ...repeated(moves.map(({ to }) => to)),
    ...paths.filter(isUnsafe).map((path) => ({
      kind: 'registry' as const,
      message: `Unsafe registry path: ${path}`,
    })),
    ...remove
      .filter((path) => moves.some(({ from }) => isWithin(path, from)))
      .map((path) => ({
        kind: 'registry' as const,
        message: `Cannot both move and remove ${path}`,
      })),
    ...only
      .filter((prefix) => !moves.some(({ from }) => from.startsWith(prefix)))
      .map((prefix) => ({
        kind: 'registry' as const,
        message: `Unknown --only prefix: ${prefix}`,
      })),
  ];
}

function blockedDestination({ to }: PathMove): readonly Problem[] {
  return parentDirectories(to)
    .filter((path) => pathExists(path) && !isDirectory(path))
    .map((path) => ({
      kind: 'collision',
      message: `Destination blocked by ${path}`,
    }));
}

function occupiedDestination(
  { to }: PathMove,
  input: PlanInput,
  facts: { readonly inventory: Inventory; readonly leftovers: Leftovers }
): readonly Problem[] {
  if (!pathExists(to)) return [];
  if (facts.inventory.tracked.has(to))
    return [
      { kind: 'collision', message: `Destination exists: ${to} is tracked` },
    ];
  const disposable = facts.leftovers.atDestinations;
  const kept = input.untracked.filter(
    (path) =>
      isWithin(path, to) && !disposable.some((gone) => isWithin(path, gone))
  );
  if (kept.length > 0)
    return [
      {
        kind: 'leftover',
        message: `Destination exists: ${to} holds untracked files git does not ignore (${kept.slice(0, 3).join(', ')}); move them away, or run: git clean -fdx -- ${to}`,
      },
    ];
  if (input.purge) return [];
  return [
    {
      kind: 'leftover',
      message: `Destination exists: ${to} is only an untracked leftover from an earlier run; pass --purge-ignored, or run: git clean -fdx -- ${to}`,
    },
  ];
}

function strandedSources(
  done: readonly PathMove[],
  input: PlanInput,
  leftovers: Leftovers
): readonly Problem[] {
  const stranded = input.untracked.filter(
    (path) =>
      done.some(({ from, to }) => from !== to && isWithin(path, from)) &&
      !leftovers.atSources.some((gone) => isWithin(path, gone))
  );
  return stranded.map((path) => ({
    kind: 'leftover',
    message: `${path} is untracked in a directory that already moved; move or delete it`,
  }));
}

function groupOf(path: string): string {
  return path.split('/').slice(0, 2).join('/');
}

function unmappedProblems(
  files: readonly string[],
  input: PlanInput,
  missing: readonly PathMove[]
): readonly Problem[] {
  if (input.only.length > 0) return [];
  const remove = input.registry.removeAfterMove ?? [];
  const counts = new Map<string, number>();
  for (const path of files) {
    if (
      !/^(libs|pkgs|specs)\//.test(path) ||
      !input.tracked.has(path) ||
      remove.includes(path) ||
      missing.some(({ from }) => isWithin(path, from))
    )
      continue;
    counts.set(groupOf(path), (counts.get(groupOf(path)) ?? 0) + 1);
  }
  return [...counts].map(([path, count]) => ({
    kind: 'unmapped',
    message: `Unmapped tracked path: ${path} (${String(count)} files)`,
  }));
}

export interface PlanFacts {
  readonly inventory: Inventory;
  readonly leftovers: Leftovers;
  readonly pending: readonly PathMove[];
  readonly done: readonly PathMove[];
  readonly missing: readonly PathMove[];
  readonly unchanged: readonly string[];
}

export function planProblems(
  input: PlanInput,
  facts: PlanFacts
): readonly Problem[] {
  const { pending, done, missing, unchanged, leftovers } = facts;
  return [
    ...registryProblems(input),
    ...missing.map(({ from, to }) => ({
      kind: 'missing-source' as const,
      message: `Missing both ${from} and ${to}`,
    })),
    ...pending.flatMap(blockedDestination),
    ...pending.flatMap((move) => occupiedDestination(move, input, facts)),
    ...strandedSources(done, input, leftovers),
    ...unmappedProblems(unchanged, input, missing),
  ];
}
