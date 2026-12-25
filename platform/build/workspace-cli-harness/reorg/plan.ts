import { mapPath, type RenamePlan } from '../naming/rename-plan';
import { findLeftovers, type Leftovers, type MoveStates } from './leftovers';
import { type Inventory, type PlanInput, planProblems } from './plan-checks';
import type { Problem } from './problems';
import {
  isWithin,
  type PathMove,
  type Registry,
  registryMoves,
  workspaceMoves,
} from './registry';
import { parentDirectories, pathExists, withParents } from './repository';

export interface Plan {
  readonly moves: RenamePlan;
  readonly names: ReadonlyMap<string, string>;
  readonly paths: ReadonlyMap<string, string>;
  readonly manifests: ReadonlySet<string>;
  readonly tracked: ReadonlySet<string>;
  readonly targets: ReadonlySet<string>;
  readonly remove: readonly string[];
  readonly states: MoveStates;
  readonly leftovers: Leftovers;
}

interface SortedMoves extends MoveStates {
  readonly missing: readonly PathMove[];
}

interface ExpandedFiles {
  readonly files: ReadonlyMap<string, string>;
  readonly unchanged: readonly string[];
  readonly problems: readonly Problem[];
}

function moveState(
  { from, to }: PathMove,
  { tracked, untracked }: Inventory
): 'pending' | 'done' | 'missing' {
  if (from === to) return tracked.has(to) ? 'done' : 'missing';
  if (tracked.has(from)) return pathExists(from) ? 'pending' : 'missing';
  if (tracked.has(to)) return pathExists(to) ? 'done' : 'missing';
  if (untracked.has(from)) return 'pending';
  return untracked.has(to) ? 'done' : 'missing';
}

function sortMoves(input: PlanInput, inventory: Inventory): SortedMoves {
  const { only, registry } = input;
  const selected = ({ from }: PathMove) => isSelected(from, only);
  const states = registryMoves(registry).map((move) => ({
    move,
    state: moveState(move, inventory),
  }));
  const having = (wanted: string) =>
    states.filter(({ state }) => state === wanted).map(({ move }) => move);
  return {
    pending: having('pending').filter(selected),
    done: having('done').filter(selected),
    missing: having('missing'),
    partial: only.length > 0,
  };
}

function isSelected(path: string, only: readonly string[]): boolean {
  return only.length === 0 || only.some((prefix) => path.startsWith(prefix));
}

function mapMoves(
  pending: readonly PathMove[],
  files: ReadonlySet<string>
): RenamePlan {
  const dirs = new Map<string, string>();
  const mapped = new Map<string, string>();
  for (const { from, to } of pending)
    (files.has(from) ? mapped : dirs).set(from, to);
  return { dirs, files: mapped, collisions: [] };
}

function blockedByFiles(
  files: ReadonlyMap<string, string>,
  destinations: ReadonlyMap<string, string>
): readonly Problem[] {
  const parents = new Set([...files.values()].flatMap(parentDirectories));
  return [...parents]
    .filter((directory) => destinations.has(directory.toLowerCase()))
    .map((directory) => ({
      kind: 'collision',
      message: `File blocks destination: ${directory}`,
    }));
}

function expandFiles(
  moves: RenamePlan,
  candidates: readonly string[]
): ExpandedFiles {
  const problems: Problem[] = [];
  const unchanged: string[] = [];
  const files = new Map(moves.files);
  const destinations = new Map<string, string>();
  for (const file of candidates) {
    const to = mapPath(moves, file);
    const prior = destinations.get(to.toLowerCase());
    if (prior !== undefined)
      problems.push({
        kind: 'collision',
        message: `File collision: ${prior} and ${file} both become ${to}`,
      });
    destinations.set(to.toLowerCase(), file);
    if (file === to) unchanged.push(file);
    else if (pathExists(file)) files.set(file, to);
    else
      problems.push({
        kind: 'missing-source',
        message: `Missing source: ${file}`,
      });
  }
  return {
    files,
    unchanged,
    problems: [...problems, ...blockedByFiles(files, destinations)],
  };
}

function renamedWorkspaces(registry: Registry, pending: readonly PathMove[]) {
  const sources = new Set(pending.map(({ from }) => from));
  const workspaces = workspaceMoves(registry).filter(({ from }) =>
    sources.has(from)
  );
  return {
    names: new Map(workspaces.map(({ oldName, name }) => [oldName, name])),
    manifests: new Set(workspaces.map(({ from }) => `${from}/package.json`)),
  };
}

function withoutLeftovers(
  untracked: readonly string[],
  { atSources, atDestinations }: Leftovers
): readonly string[] {
  const disposable = [...atSources, ...atDestinations];
  return untracked.filter(
    (path) => !disposable.some((gone) => isWithin(path, gone))
  );
}

export function planMoves(input: PlanInput): {
  readonly plan: Plan;
  readonly problems: readonly Problem[];
} {
  const { registry, tracked, untracked, only } = input;
  const inventory = {
    tracked: withParents(tracked),
    untracked: withParents(untracked),
  };
  const states = sortMoves(input, inventory);
  const { pending } = states;
  const leftovers = findLeftovers(states, untracked);
  const moves = mapMoves(pending, new Set([...tracked, ...untracked]));
  const { files, unchanged, problems } = expandFiles(moves, [
    ...tracked,
    ...withoutLeftovers(untracked, leftovers),
  ]);
  const plan = {
    ...renamedWorkspaces(registry, pending),
    moves: { ...moves, files },
    paths: new Map(pending.map(({ from, to }) => [from, to])),
    tracked,
    targets: inventory.tracked,
    remove: (registry.removeAfterMove ?? []).filter(
      (path) => isSelected(path, only) && tracked.has(path)
    ),
    states,
    leftovers,
  };
  const facts = { ...states, inventory, leftovers, unchanged };
  return { plan, problems: [...planProblems(input, facts), ...problems] };
}
