import type {
  InvariantSpec,
  ScenarioTarget,
} from '@pkgs/deterministic-scenario-shared-ts/target';
import { catalogProblems } from '@pkgs/deterministic-scenario-shared-ts/target';

export type CatalogFacts = {
  readonly targets: readonly ScenarioTarget[];
  readonly exists: (path: string) => boolean;
};

function repeatedIds(targets: readonly ScenarioTarget[]): readonly string[] {
  return [...Map.groupBy(targets, ({ id }) => id)].flatMap(([id, same]) =>
    same.length > 1 ? [`${id} names ${String(same.length)} targets`] : []
  );
}

function conflictingInvariants(
  targets: readonly ScenarioTarget[]
): readonly string[] {
  const claims = Map.groupBy(
    targets.flatMap(({ invariants }) => invariants),
    ({ id }) => id
  );
  return [...claims].flatMap(([id, same]) =>
    new Set(same.map(({ contract, timing }) => `${timing} ${contract}`)).size >
    1
      ? [`invariant ${id} means different things on different targets`]
      : []
  );
}

const NAMED_FILE =
  /(?:[\w.-]+\/)*[\w.-]+\.(?:feature|qnt|dmn|ya?ml|tsx?|sql|md|json)\b/g;

export function filesNamedIn(basis: string): readonly string[] {
  const named = basis.match(NAMED_FILE) ?? [];
  const first = named[0] ?? '';
  const folder = first.slice(0, first.lastIndexOf('/') + 1);
  return named.map((path) => (path.includes('/') ? path : `${folder}${path}`));
}

function basisProblems(
  { id, basis }: Pick<InvariantSpec, 'id' | 'basis'>,
  exists: CatalogFacts['exists']
): readonly string[] {
  const named = filesNamedIn(basis);
  return named.length === 0
    ? [`${id} names no file that states it, only "${basis}"`]
    : named
        .filter((path) => !exists(path))
        .map((path) => `${id} rests on ${path}, which does not exist`);
}

function brokenReferences({
  targets,
  exists,
}: CatalogFacts): readonly string[] {
  const missing = targets.flatMap(({ id, sources, invariants }) => [
    ...sources
      .filter((source) => !exists(source))
      .map((source) => `${id} exercises ${source}, which does not exist`),
    ...invariants.flatMap((invariant) => basisProblems(invariant, exists)),
  ]);
  return [...new Set(missing)];
}

export function targetProblems(facts: CatalogFacts): readonly string[] {
  const { targets } = facts;
  return [
    ...repeatedIds(targets),
    ...conflictingInvariants(targets),
    ...targets.flatMap(catalogProblems),
    ...brokenReferences(facts),
  ];
}
