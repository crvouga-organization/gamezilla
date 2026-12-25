// @io-wall-ok filesystem
import { readdirSync } from 'node:fs';
import { removeTree } from '@platform/fs-server/remove-tree';
import {
  isWithin,
  type PathMove,
  reverseMoves,
  translatePath,
} from './registry';
import {
  childDirectories,
  ignoredPaths,
  isDirectory,
  listFiles,
  pathExists,
} from './repository';

export const OLD_ROOTS = ['libs', 'pkgs', 'specs'] as const;

export interface MoveStates {
  readonly pending: readonly PathMove[];
  readonly done: readonly PathMove[];
  readonly partial: boolean;
}

export interface Leftovers {
  readonly atSources: readonly string[];
  readonly atDestinations: readonly string[];
}

function oldAreas({ pending, done, partial }: MoveStates): readonly string[] {
  const sources = [...pending, ...done].map(({ from }) => from);
  return partial
    ? sources
    : [...OLD_ROOTS, ...sources.filter((path) => isWithin(path, 'apps'))];
}

function ignoredEntries(areas: readonly string[]): readonly string[] {
  const present = areas.filter(pathExists);
  if (present.length === 0) return [];
  return listFiles(
    '.',
    '--others',
    '--ignored',
    '--exclude-standard',
    '--directory',
    '--',
    ...present
  );
}

function ignoredWhenMoved(
  untracked: readonly string[],
  moves: readonly PathMove[]
): readonly string[] {
  const counterparts = untracked
    .filter((path) => moves.some(({ from }) => isWithin(path, from)))
    .map((path) => ({ path, moved: translatePath(path, moves) }));
  const ignored = ignoredPaths(
    '.',
    counterparts.map(({ moved }) => moved)
  );
  return counterparts
    .filter(({ moved }) => ignored.has(moved))
    .map(({ path }) => path);
}

function distinct(...groups: readonly (readonly string[])[]): string[] {
  const paths = groups.flat().map((path) => path.replace(/\/$/, ''));
  return [...new Set(paths)].sort();
}

export function findLeftovers(
  states: MoveStates,
  untracked: readonly string[]
): Leftovers {
  return {
    atSources: distinct(
      ignoredEntries(oldAreas(states)),
      ignoredWhenMoved(untracked, states.done)
    ),
    atDestinations: distinct(
      ignoredEntries(states.pending.map(({ to }) => to)),
      ignoredWhenMoved(untracked, reverseMoves(states.pending))
    ),
  };
}

function removeWithoutFiles(directory: string): void {
  if (!isDirectory(directory)) return;
  const entries = readdirSync(directory, {
    recursive: true,
    withFileTypes: true,
  });
  if (entries.every((entry) => entry.isDirectory())) removeTree(directory);
}

export function purgeDestinations(
  states: MoveStates,
  leftovers: Leftovers
): void {
  for (const path of leftovers.atDestinations) removeTree(path);
  for (const { to } of states.pending) removeWithoutFiles(to);
}

export function purgeSources(states: MoveStates, leftovers: Leftovers): void {
  for (const path of leftovers.atSources) removeTree(path);
  const areas = oldAreas(states);
  for (const area of areas) {
    for (const name of childDirectories(area))
      removeWithoutFiles(`${area}/${name}`);
  }
  for (const area of [...areas, ...OLD_ROOTS]) removeWithoutFiles(area);
}
