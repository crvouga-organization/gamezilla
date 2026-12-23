import type { KnownTarget } from '@libs/exploratory-testing-harness-ts/catalog-targets';
import {
  coveringTargets,
  selected,
} from '@libs/exploratory-testing-harness-ts/catalog-targets';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { Place } from './detection-budget';
import type { Mutant } from './mutant';
import type { PlacedMutant } from './search-mutant';

export type PlaceableTarget = Pick<KnownTarget, 'id' | 'group' | 'sources'>;

export type Placement = {
  readonly placed: readonly PlacedMutant[];
  readonly uncovered: Record<string, string[]>;
};

function placesOf(targets: readonly PlaceableTarget[]): readonly Place[] {
  const closestFirst = targets.toSorted(
    (left, right) => left.sources.length - right.sources.length
  );
  return [...Map.groupBy(closestFirst, ({ group }) => group)].map(
    ([group, members]) => ({ group, targets: members.map(({ id }) => id) })
  );
}

export type Share = {
  readonly own: readonly PlacedMutant[];
  readonly others: readonly Mutant[];
};

function shardOf(at: number, of: number): number {
  assert.positive(of, 'planted defects are shared by at least one shard');
  return (at % of) + 1;
}

export function shareOf(
  placed: readonly PlacedMutant[],
  [index, of]: readonly [number, number]
): Share {
  return {
    own: placed.filter((_, at) => shardOf(at, of) === index),
    others: placed.flatMap(({ mutant }, at) =>
      shardOf(at, of) === index ? [] : [mutant]
    ),
  };
}

export function placeMutants(
  mutants: readonly Mutant[],
  targets: readonly PlaceableTarget[],
  only: readonly string[]
): Placement {
  const placed: PlacedMutant[] = [];
  const uncovered: Record<string, string[]> = {};
  for (const mutant of mutants) {
    const covering = coveringTargets(targets, [mutant.file]);
    const wanted = covering.filter(({ id }) => selected(id, only));
    if (covering.length === 0) (uncovered[mutant.file] ??= []).push(mutant.id);
    else if (wanted.length > 0)
      placed.push({ mutant, places: placesOf(wanted) });
  }
  return { placed, uncovered };
}
