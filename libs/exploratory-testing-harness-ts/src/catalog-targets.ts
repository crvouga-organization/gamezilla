import { committedCatalog } from '@libs/scenario-catalog-harness-ts/catalog-files';
import { SCENARIO_GROUPS } from '@libs/scenario-catalog-harness-ts/scenario-groups';
import type { TargetGroup } from './stint-plan';

export type KnownTarget = {
  readonly id: string;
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
      ([id, { sources, invariants }]) => ({
        id,
        group: group.name,
        sources,
        invariants,
      })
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
