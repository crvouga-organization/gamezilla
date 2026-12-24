// @io-wall-ok filesystem
import { lstatSync } from 'node:fs';
import { posix } from 'node:path';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { mapPath, type RenamePlan } from '../naming/rename-plan';

type Tier = 'product' | 'platform';
interface App {
  oldPath: string;
  oldName: string;
  newName: string;
}
interface Move {
  from: string;
  to: string;
}

export interface Registry {
  contexts: {
    id: string;
    tier: Tier;
    test: string;
    specsFrom: string | null;
    game?: boolean;
  }[];
  packages: (App & {
    tier: Tier;
    context: string;
    game?: string;
    note?: string;
  })[];
  apps: App[];
  specFiles: Move[];
  removeAfterMove: string[];
}

export interface Plan {
  moves: RenamePlan;
  names: Map<string, string>;
  paths: Map<string, string>;
  tracked: Set<string>;
  targets: Set<string>;
  remove: string[];
  partial: boolean;
}

type Row = Move | (Move & { oldName: string; name: string });

export function workspaceMoves(registry: Registry) {
  const packages = registry.packages.map(
    ({ oldPath, oldName, tier, game, context, newName }) => ({
      from: oldPath,
      to: game
        ? `product/games/${game}/${newName}`
        : `${tier}/${context}/${newName}`,
      oldName,
      name: `@${tier}/${newName}`,
    })
  );
  const apps = registry.apps.map(({ oldPath, oldName, newName }) => ({
    from: oldPath,
    to: `apps/${newName}`,
    oldName,
    name: `@apps/${newName}`,
  }));
  return [...packages, ...apps];
}

function rows(registry: Registry): Row[] {
  const specs = registry.contexts.flatMap(({ specsFrom, game, id, tier }) =>
    specsFrom === null
      ? []
      : [
          {
            from: specsFrom,
            to: game ? `product/games/${id}/specs` : `${tier}/${id}/specs`,
          },
        ]
  );
  return [...workspaceMoves(registry), ...specs, ...registry.specFiles];
}

function unique(values: string[]) {
  const seen = new Set<string>();
  for (const value of values) {
    if (!value || seen.has(value.toLowerCase()))
      throw new Error(`Collision or empty registry entry: ${value}`);
    seen.add(value.toLowerCase());
  }
}

function validatePath(path: string) {
  if (
    !path ||
    posix.isAbsolute(path) ||
    /(^|\/)(\.\.?|\.git|)(\/|$)/.test(path) ||
    path.includes('\\')
  ) {
    throw new Error(`Unsafe registry path: ${path}`);
  }
}

function targetsOf(files: Iterable<string>) {
  const targets = new Set(['.']);
  for (const file of files) {
    for (let path = file; !targets.has(path); path = posix.dirname(path))
      targets.add(path);
  }
  return targets;
}

function checkDestination(to: string) {
  if (lstatSync(to, { throwIfNoEntry: false }))
    throw new Error(`Destination exists: ${to}`);
  for (let dir = posix.dirname(to); dir !== '.'; dir = posix.dirname(dir)) {
    const stat = lstatSync(dir, { throwIfNoEntry: false });
    if (stat && !stat.isDirectory())
      throw new Error(`Destination blocked by ${dir}`);
  }
}

function validateRows(entries: Row[], inventory: Set<string>, only: string[]) {
  for (const prefix of only) {
    if (!entries.some(({ from }) => from.startsWith(prefix)))
      throw new Error(`Unknown --only prefix: ${prefix}`);
  }
  for (const { from, to } of entries) {
    validatePath(from);
    validatePath(to);
    const present = inventory.has(from) ? from : to;
    if (
      !inventory.has(present) ||
      !lstatSync(present, { throwIfNoEntry: false })
    ) {
      throw new Error(`Missing both ${from} and ${to}`);
    }
    if (present !== to) checkDestination(to);
  }
}

// Presence in git's inventory distinguishes an ignored cache left behind by a
// previous move from a source directory that still needs moving.
export function planMoves(
  registry: Registry,
  tracked: Set<string>,
  others: string[],
  only: string[]
): Plan {
  const entries = rows(registry);
  const workspaces = entries.filter((row) => 'oldName' in row);
  unique(workspaces.map((row) => row.oldName));
  unique(workspaces.map((row) => row.name));
  unique([...entries.map((row) => row.from), ...registry.removeAfterMove]);
  unique(entries.map((row) => row.to));
  const inventory = targetsOf([...tracked, ...others]);
  validateRows(entries, inventory, only);
  const paths = new Map<string, string>();
  const names = new Map<string, string>();
  const dirs = new Map<string, string>();
  const files = new Map<string, string>();
  const moves = { dirs, files, collisions: [] };
  const selected = (path: string) =>
    !only.length || only.some((prefix) => path.startsWith(prefix));
  for (const row of entries) {
    const { from, to } = row;
    if (!inventory.has(from) || from === to || !selected(from)) continue;
    paths.set(from, to);
    if ('oldName' in row) names.set(row.oldName, row.name);
    if (tracked.has(from) || others.includes(from)) files.set(from, to);
    else dirs.set(from, to);
  }
  for (const path of registry.removeAfterMove) validatePath(path);
  const remove = registry.removeAfterMove.filter(
    (path) => selected(path) && tracked.has(path)
  );
  const plan = {
    moves,
    names,
    paths,
    tracked,
    targets: targetsOf(tracked),
    remove,
    partial: only.length > 0,
  };
  expandMoves(plan, files, others);
  assert.ok(
    remove.every((file) => !files.has(file)),
    'Cannot both move and remove a file'
  );
  return plan;
}

function expandMoves(plan: Plan, files: Map<string, string>, others: string[]) {
  const { moves, tracked, partial, remove } = plan;
  const destinations = new Set<string>();
  for (const file of [...tracked, ...others]) {
    const to = mapPath(moves, file);
    const key = to.toLowerCase();
    if (destinations.has(key)) throw new Error(`File collision: ${to}`);
    destinations.add(key);
    if (file !== to) {
      if (!lstatSync(file, { throwIfNoEntry: false }))
        throw new Error(`Missing source: ${file}`);
      files.set(file, to);
    } else if (
      !partial &&
      /^(libs|pkgs|specs)\//.test(file) &&
      tracked.has(file) &&
      !remove.includes(file)
    ) {
      throw new Error(`Unmapped tracked path: ${file}`);
    }
  }
  for (const to of files.values()) {
    for (let dir = posix.dirname(to); dir !== '.'; dir = posix.dirname(dir)) {
      if (destinations.has(dir.toLowerCase()))
        throw new Error(`File blocks destination: ${dir}`);
    }
  }
}
