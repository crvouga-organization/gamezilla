import type { RunsAtFidelities } from '@platform/deterministic-scenario-shared/fidelity-gaps';
import { committedCatalog } from '@product/scenario-catalog-harness/catalog-files';
import { SCENARIO_GROUPS } from '@product/scenario-catalog-harness/scenario-groups';
import type { TargetGroup } from './stint-plan';

export type KnownTarget = RunsAtFidelities & {
  readonly group: string;
  readonly sources: readonly string[];
  readonly actions: readonly string[];
  readonly faults: readonly string[];
  readonly networks: readonly string[];
  readonly invariants: readonly string[];
};

export function selected(id: string, only: readonly string[]): boolean {
  return only.length === 0 || only.some((prefix) => id.startsWith(prefix));
}

export function knownTargets(): readonly KnownTarget[] {
  return SCENARIO_GROUPS.flatMap((group) =>
    Object.entries(committedCatalog(group)?.targets ?? {}).map(
      ([
        id,
        { sources, actions, faults, networks, invariants, fidelities, gaps },
      ]) => ({
        id,
        group: group.name,
        sources,
        actions,
        faults,
        networks,
        invariants,
        fidelities,
        gaps,
      })
    )
  );
}

export function coveringTargets<Covering extends Pick<KnownTarget, 'sources'>>(
  targets: readonly Covering[],
  paths: readonly string[]
): readonly Covering[] {
  return targets.filter(({ sources }) =>
    sources.some((source) =>
      paths.some((path) => path === source || path.startsWith(`${source}/`))
    )
  );
}

export function groupsOf(
  targets: readonly KnownTarget[],
  only: readonly string[]
): readonly TargetGroup[] {
  const chosen = targets.filter(({ id }) => selected(id, only));
  return [...Map.groupBy(chosen, ({ group }) => group)].map(
    ([name, members]) => ({ name, targets: members.length })
  );
}
