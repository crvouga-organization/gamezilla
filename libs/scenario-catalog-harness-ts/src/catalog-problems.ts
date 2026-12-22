import type { ScenarioTarget } from '@pkgs/deterministic-scenario-shared-ts/target';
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

export function brokenReferences({
  targets,
  exists,
}: CatalogFacts): readonly string[] {
  const missing = targets.flatMap(({ id, sources, invariants }) => [
    ...sources
      .filter((source) => !exists(source))
      .map((source) => `${id} exercises ${source}, which does not exist`),
    ...invariants
      .filter(({ basis }) => !exists(basis))
      .map(
        (claim) => `${claim.id} rests on ${claim.basis}, which does not exist`
      ),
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
