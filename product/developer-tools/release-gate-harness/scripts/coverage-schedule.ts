import { assert } from '@platform/assert-shared/singleton';

/** Seconds each package took under Verify Nightly coverage on 31 December 2026. */
const COVERAGE_SECONDS: Readonly<Record<string, number>> = {
  '@product/game-plugins-harness': 1380,
  '@product/app-shell-harness': 800,
  '@platform/sync-engine-harness': 678,
  '@product/light-cycles-harness': 326,
  '@product/question-scenarios-harness': 239,
  '@product/billing-harness': 184,
  '@apps/api': 177,
  '@product/storybook-harness': 172,
  '@product/app-scenarios-harness': 161,
  '@platform/service-scenarios-harness': 156,
  '@platform/db-schema-harness': 119,
  '@product/puzzle-scenarios-harness': 102,
  '@product/turn-game-scenarios-harness': 88,
  '@platform/matchmaking-formal-harness': 78,
  '@product/game-scenarios-harness': 77,
  '@product/friends-harness': 68,
  '@product/command-scenarios-harness': 65,
  '@platform/workspace-cli-harness': 65,
  '@apps/client': 50,
  '@product/subscription-scenarios-harness': 49,
  '@product/chess-board-harness': 42,
  '@platform/storage-scenarios-harness': 42,
  '@platform/sign-in-scenarios-harness': 41,
};
/** What a package that was never timed is taken to need. */
const UNTIMED_SECONDS = 10;

function batchSeconds<T extends { plan: { name: string } }>(
  batch: readonly T[]
): number {
  return batch.reduce(
    (sum, item) => sum + (COVERAGE_SECONDS[item.plan.name] ?? UNTIMED_SECONDS),
    0
  );
}

export function coverageQueue<T extends { plan: { name: string } }>(
  batches: readonly T[][],
  jobs: number
): T[][] {
  const queue = [...batches];
  if (jobs <= 1) return queue;
  return queue.sort((a, b) => batchSeconds(b) - batchSeconds(a));
}

/**
 * This part's share of the batches: the longest go first, each to the part
 * with the least time so far, so every part ends at about the same time.
 */
export function coverageShare<T extends { plan: { name: string } }>(
  batches: readonly T[][],
  part: { readonly index: number; readonly count: number }
): T[][] {
  assert.ok(
    Number.isInteger(part.count) && part.count >= 1,
    'coverage parts are counted in whole numbers'
  );
  assert.ok(
    Number.isInteger(part.index) && part.index >= 0 && part.index < part.count,
    'a coverage part is one of its parts'
  );
  if (part.count === 1) return [...batches];
  const loads = Array.from({ length: part.count }, () => 0);
  const owner = new Map<T[], number>();
  const order = batches
    .map((batch, position) => ({ batch, position }))
    .sort(
      (a, b) =>
        batchSeconds(b.batch) - batchSeconds(a.batch) || a.position - b.position
    );
  for (const { batch } of order) {
    const least = loads.indexOf(Math.min(...loads));
    owner.set(batch, least);
    loads[least] = (loads[least] ?? 0) + batchSeconds(batch);
  }
  return batches.filter((batch) => owner.get(batch) === part.index);
}
