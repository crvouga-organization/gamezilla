import { assert } from '@pkgs/assert-root-shared-ts/singleton';

export type TargetGroup = {
  readonly name: string;
  readonly targets: number;
};

export type LaneStint = {
  readonly group: string;
  readonly share: number;
  readonly rechecks: boolean;
};

export type LanePlan = readonly LaneStint[];

const MAX_SHARDS = 40;
const MAX_LANES = 16;

function weightOf({ targets }: TargetGroup): number {
  return Math.sqrt(Math.max(1, targets));
}

function lanesPerGroup(
  groups: readonly TargetGroup[],
  lanes: number
): readonly number[] {
  const given = groups.map(() => 1);
  for (let lane = groups.length; lane < lanes; lane++) {
    let neediest = 0;
    let need = 0;
    let has = 1;
    for (const [at, group] of groups.entries()) {
      const next = (given[at] ?? 0) + 1;
      if (weightOf(group) * has <= need * next) continue;
      neediest = at;
      need = weightOf(group);
      has = next;
    }
    given[neediest] = has;
  }
  return given;
}

function wholeLanes(
  groups: readonly TargetGroup[],
  lanes: number
): readonly LanePlan[] {
  const given = lanesPerGroup(groups, lanes);
  return groups.flatMap(({ name }, at) => {
    const length = given[at] ?? 0;
    assert.inRange(length, 1, lanes, 'every group has a lane');
    return Array.from({ length }, (_, index) => [
      { group: name, share: 1, rechecks: index === 0 },
    ]);
  });
}

type SharedLane = {
  weight: number;
  readonly groups: TargetGroup[];
};

function stintsOf({ weight, groups }: SharedLane): LanePlan {
  assert.positive(weight, 'a shared lane has a group');
  const stints: LaneStint[] = [];
  for (const group of groups)
    stints.push({
      group: group.name,
      share: weightOf(group) / weight,
      rechecks: true,
    });
  return stints;
}

function sharedLanes(
  groups: readonly TargetGroup[],
  lanes: number
): readonly LanePlan[] {
  assert.inRange(lanes, 1, MAX_SHARDS * MAX_LANES, 'somebody explores');
  const taken = Array.from(
    { length: lanes },
    (): SharedLane => ({ weight: 0, groups: [] })
  );
  const heaviestFirst = groups.toSorted(
    (left, right) => weightOf(right) - weightOf(left)
  );
  for (const group of heaviestFirst) {
    const [lightest] = taken.toSorted(
      (left, right) => left.weight - right.weight
    );
    if (lightest === undefined) break;
    lightest.weight += weightOf(group);
    lightest.groups.push(group);
  }
  return taken.map(stintsOf);
}

function dealtTo(
  shard: number,
  shards: number,
  plans: readonly LanePlan[]
): readonly LanePlan[] {
  assert.positive(shards, 'exploration has a runner');
  const mine: LanePlan[] = [];
  for (const [at, plan] of plans.entries())
    if (at % shards === shard) mine.push(plan);
  return mine;
}

export function planLanes(
  groups: readonly TargetGroup[],
  { shards, lanes }: { readonly shards: number; readonly lanes: number }
): readonly (readonly LanePlan[])[] {
  assert.inRange(shards, 1, MAX_SHARDS, 'exploration has a few runners');
  assert.inRange(lanes, 1, MAX_LANES, 'a runner has a few lanes');
  const total = shards * lanes;
  const plans =
    groups.length === 0
      ? []
      : groups.length <= total
        ? wholeLanes(groups, total)
        : sharedLanes(groups, total);
  return Array.from({ length: shards }, (_, shard) =>
    dealtTo(shard, shards, plans)
  );
}
