import type { ScenarioCatalog } from '@platform/regression-testing-harness/scenario-catalog';
import { faultsFor } from '@platform/regression-testing-harness/scenario-catalog';
import { faultFreeTargets } from './participation';

export function scenarioInventory(catalogs: readonly ScenarioCatalog[]) {
  const targets = catalogs.flatMap((catalog) =>
    Object.entries(catalog.targets).map(([id, target]) => ({
      id,
      ...target,
      faults: faultsFor(id, target.faults, catalog.faults),
    }))
  );
  const checks = Map.groupBy(
    targets.flatMap(({ id, invariants }) =>
      invariants.map((name) => ({ name, id }))
    ),
    ({ name }) => name
  );
  const regressions = Map.groupBy(
    catalogs.flatMap(({ regressions }) =>
      Object.entries(regressions).map(([id, { target, invariant }]) => ({
        id,
        target,
        invariant,
      }))
    ),
    ({ invariant }) => invariant
  );
  const claims = new Map(
    catalogs.flatMap(({ invariants }) => Object.entries(invariants))
  );
  const invariants = [...claims].map(([id, claim]) => ({
    id,
    ...claim,
    targets: checks.get(id)?.map(({ id }) => id) ?? [],
    regressions:
      regressions.get(id)?.map(({ id, target }) => ({ id, target })) ?? [],
  }));
  return {
    summary: {
      targets: targets.length,
      invariants: invariants.length,
      proven: invariants.filter(({ trust }) => trust === 'proven').length,
      faultActions: targets.reduce((sum, { faults }) => sum + faults.length, 0),
      withoutFaults: faultFreeTargets(catalogs),
    },
    invariants,
    targets,
  };
}
