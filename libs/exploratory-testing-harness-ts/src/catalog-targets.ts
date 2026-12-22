import { committedCatalog } from '@libs/scenario-catalog-harness-ts/catalog-files';
import { SCENARIO_GROUPS } from '@libs/scenario-catalog-harness-ts/scenario-groups';
import type { RunsAtFidelities } from '@pkgs/deterministic-scenario-shared-ts/fidelity-gaps';
import type { TargetGroup } from './stint-plan';

export type KnownTarget = RunsAtFidelities & {
  readonly group: string;
  readonly sources: readonly string[];
  readonly invariants: readonly string[];
};

export function selected(id: string, only: readonly string[]): boolean {
  return only.length === 0 || only.some((prefix) => id.startsWith(prefix));
}

export function knownTargets(): readonly KnownTarget[] {
  return SCENARIO_GROUPS.flatMap((group) =>
    Object.entries(committedCatalog(group)?.targets ?? {}).map(
      ([id, { sources, invariants, fidelities, gaps }]) => ({
        id,
        group: group.name,
        sources,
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
  const packages = new Set(
    paths.map((path) => path.split('/').slice(0, 2).join('/'))
  );
  return targets.filter(({ sources }) =>
    sources.some((source) => packages.has(source))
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
