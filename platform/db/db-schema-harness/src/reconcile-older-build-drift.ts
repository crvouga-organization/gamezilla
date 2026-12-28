import type { CatalogFacts, World } from './reconcile-world-model';
import { versionAt } from './reconcile-world-model';
import type { ChainVersion } from './schema-chain';

type Drift = {
  readonly world: World;
  readonly target: ChainVersion;
  readonly before: CatalogFacts;
  readonly table: string;
  readonly column: string;
};

function isColumnOfNewerBuild(drift: Drift): boolean {
  const { world, target, before, table, column } = drift;
  const declares = (build: ChainVersion) =>
    build.tables.some(
      (entry) =>
        entry.name === table &&
        [...entry.columns, ...entry.retired].some(({ name }) => name === column)
    );
  return (
    world.engine === 'postgres' &&
    before.tables.get(table)?.has(column) === true &&
    declares(versionAt(world, world.chain.length - 1)) &&
    !declares(target)
  );
}

function isKeyTheTableNeverHad(drift: Drift): boolean {
  const { world, target, table, column } = drift;
  const creator = world.createdBy.get(table);
  const declares = (build: ChainVersion) =>
    build.tables.some(
      ({ name, uniques }) => name === table && uniques.includes(column)
    );
  return (
    creator !== undefined &&
    declares(target) &&
    !declares(versionAt(world, creator))
  );
}

const OLDER_BUILD_DRIFT = [
  [/^(\w+)\.(\w+): column not declared by this build\b/, isColumnOfNewerBuild],
  [
    /^(\w+)\.(\w+): unique index is missing or invalid on an existing table\b/,
    isKeyTheTableNeverHad,
  ],
] as const;

export function isOlderBuildDrift(
  world: World,
  version: number,
  before: CatalogFacts,
  error: unknown
): boolean {
  if (!(error instanceof Error)) return false;
  const [heading, ...details] = error.message.split('\n');
  if (
    heading !== `db-schema ${world.engine} reconcile drift:` ||
    details.length === 0
  )
    return false;
  const target = versionAt(world, version);
  return details.every((line) =>
    OLDER_BUILD_DRIFT.some(([pattern, isExpected]) => {
      const [, table, column] = pattern.exec(line) ?? [];
      return (
        table !== undefined &&
        column !== undefined &&
        isExpected({ world, target, before, table, column })
      );
    })
  );
}
