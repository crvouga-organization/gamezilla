import { expect } from 'bun:test';
import { present } from '@pkgs/assert-root-shared-ts/present';
import {
  SAFETY_DAY_MS,
  SAFETY_INDEX,
} from '@pkgs/db-indexes-root-harness-ts/index-safety-fixtures';
import type { IndexSafety } from '@pkgs/db-indexes-root-harness-ts/index-safety-system';
import {
  INDEX_SAFETY_TARGET,
  resumeSafetyReconcile,
  runSafetyPlan,
  runSafetyReconcile,
  safetySnapshot,
  selectBuildFault,
  selectSafetyFixture,
  setRunBudget,
  setWriteInterruption,
} from '@pkgs/db-indexes-root-harness-ts/index-safety-system';
import {
  exampleSetup,
  scriptLifecycle,
} from '@pkgs/deterministic-scenario-shared-ts/script-lifecycle';
import type { SystemScript } from '@pkgs/deterministic-scenario-shared-ts/system-script';
import { setWorld, stepsFor } from '@pkgs/gherkin-shared-ts/registry';

type World = SystemScript<IndexSafety>;
const { Given, When, Then } = stepsFor<World>();
export function indexLifecycle(target = INDEX_SAFETY_TARGET) {
  return scriptLifecycle(({ testId }) => target.open(exampleSetup(testId)));
}
setWorld(indexLifecycle());

Given('the online table has 9999 rows and the minimum is 10000', (world) =>
  world.apply(selectSafetyFixture, 'below row threshold')
);
Given('the online table has 10000 rows and the minimum is 10000', (world) =>
  world.apply(selectSafetyFixture, 'at row threshold')
);
Given('the online table has 10001 rows and the minimum is 10000', (world) =>
  world.apply(selectSafetyFixture, 'above row threshold')
);
Given(
  'a lookup would improve by a factor of 2.99 with a minimum of 3',
  (world) => world.apply(selectSafetyFixture, 'below improvement')
);
Given('a lookup would improve by a factor of 3 with a minimum of 3', (world) =>
  world.apply(selectSafetyFixture, 'at improvement')
);
Given(
  'a lookup would improve by a factor of 3.01 with a minimum of 3',
  (world) => world.apply(selectSafetyFixture, 'above improvement')
);
Given('two statements look up notes by the same author', (world) =>
  world.apply(selectSafetyFixture, 'duplicate lookup')
);
Given(
  'notes are looked up by author and by owner with a limit of one index',
  (world) => world.apply(selectSafetyFixture, 'per table cap')
);
Given('notes are looked up only by primary key', (world) =>
  world.apply(selectSafetyFixture, 'primary lookup')
);
Given('only live notes are looked up by primary key', (world) =>
  world.apply(selectSafetyFixture, 'primary lookup of live rows')
);
Given('two lookups constrain author and owner in opposite orders', (world) =>
  world.apply(selectSafetyFixture, 'reordered lookup')
);
Given(
  'one lookup uses the author and one uses both author and owner',
  (world) => world.apply(selectSafetyFixture, 'narrower lookup')
);
Given('no lookups are requested', (world) =>
  world.apply(selectSafetyFixture, 'empty workload')
);
Given('a migration needs an author lookup on an empty notes table', (world) =>
  world.apply(selectSafetyFixture, 'migration on empty table')
);
Given('a retiring author index is needed again', (world) =>
  world.apply(selectSafetyFixture, 'desired retirement')
);
Given(
  'the retiring author index has had no scans since retirement began',
  (world) => world.apply(selectSafetyFixture, 'retirement begins')
);
Given('the retiring author index has had one new scan in 31 days', (world) =>
  world.apply(selectSafetyFixture, 'used retirement')
);
Given(
  'an owned index is no longer needed and has no retirement date',
  (world) => world.apply(selectSafetyFixture, 'new retirement')
);
Given('an obsolete index led by the primary key is still scanned', (world) =>
  world.apply(selectSafetyFixture, 'primary-led leftover')
);
Given('a scanned obsolete index repeats an operator index', (world) =>
  world.apply(selectSafetyFixture, 'repeated leftover')
);
Given(
  'a scanned obsolete index is a prefix of an expired wider index',
  (world) => world.apply(selectSafetyFixture, 'covered leftover')
);
Given('a scanned obsolete index extends an operator index', (world) =>
  world.apply(selectSafetyFixture, 'shadowing leftover')
);
Given('the scan count at retirement was 5 and is now unavailable', (world) =>
  world.apply(selectSafetyFixture, 'missing usage')
);
Given('the scan count at retirement was 5 and is now 0', (world) =>
  world.apply(selectSafetyFixture, 'reset usage')
);
Given('the run stops before building the author index', (world) =>
  world.apply(selectBuildFault, 'crash before build')
);
Given('the run stops after building the author index', (world) =>
  world.apply(selectBuildFault, 'crash after build')
);
Given('the run stops with an invalid author index', (world) =>
  world.apply(selectBuildFault, 'crash invalid build')
);
Given('the lock needed to build the author index is held elsewhere', (world) =>
  world.apply(selectBuildFault, 'lock contention')
);
Given('the database rejects the author index build', (world) =>
  world.apply(selectBuildFault, 'failed build')
);
Given(
  'notes need an author index and only the manually created title index exists',
  (world) => world.apply(selectSafetyFixture, 'new build')
);
Given(
  'notes need author and owner indexes with a limit of one build per run',
  (world) => world.apply(selectSafetyFixture, 'two builds')
);
Given('the database operator created an ordinary and a unique index', (world) =>
  world.apply(selectSafetyFixture, 'operator indexes')
);
Given('a primary key has an automatic index name', (world) =>
  world.apply(selectSafetyFixture, 'primary impostor')
);
Given('a unique index has an automatic index name', (world) =>
  world.apply(selectSafetyFixture, 'unique impostor')
);
Given('an invalid unique index has an automatic index name', (world) =>
  world.apply(selectSafetyFixture, 'invalid unique')
);
Given('a unique index has the name proposed for an ordinary index', (world) =>
  world.apply(selectSafetyFixture, 'desired unique name')
);
Given(
  'notes need author and owner indexes, the unused title and author indexes began retiring 31 days ago, and the body and manually created title indexes remain',
  (world) => world.apply(selectSafetyFixture, 'mixed reconciliation')
);
Given('the retirement age is {int} days', (world, days: number) =>
  world.advanceTime(days * SAFETY_DAY_MS)
);
Given('the run budget is {int} milliseconds', (world, budget: number) =>
  world.apply(setRunBudget, budget)
);
Given('an interrupted run has occurred', (world) =>
  world.apply(runSafetyReconcile)
);
Given('a successful run has occurred', (world) =>
  world.apply(runSafetyReconcile)
);
When('the reconciler runs', (world) => world.apply(runSafetyReconcile));
Given(
  'a run was interrupted before write {int}',
  async (world, position: number) => {
    await world.apply(setWriteInterruption, position, false);
    await world.apply(runSafetyReconcile);
    expect(await world.read((s) => s.writes.length)).toBe(position);
    expect(
      await world.read(
        (s) => s.error !== null || (s.report?.remaining.length ?? 0) > 0
      )
    ).toBe(true);
  }
);
Given(
  'a run was interrupted after write {int}',
  async (world, position: number) => {
    await world.apply(setWriteInterruption, position, true);
    await world.apply(runSafetyReconcile);
    expect(await world.read((s) => s.writes.length)).toBe(position);
    expect(
      await world.read(
        (s) => s.error !== null || (s.report?.remaining.length ?? 0) > 0
      )
    ).toBe(true);
  }
);
When('the reconciler plans', (world) => world.apply(runSafetyPlan));
When('a fresh reconciler runs', (world) => world.apply(resumeSafetyReconcile));

Then('the owned index is present', async (world) => {
  expect(await world.read((s) => s.db.introspectIndexes())).toContainEqual(
    expect.objectContaining({ name: SAFETY_INDEX })
  );
});
Then('the owned index is absent', async (world) => {
  const indexes = await world.read((s) => s.db.introspectIndexes());
  expect(indexes.some((ix) => ix.name === SAFETY_INDEX)).toBe(false);
});
Then('the owned index is the only owned index', async (world) => {
  expect(await world.read((s) => s.db.getOwnedIndexNames())).toEqual([
    SAFETY_INDEX,
  ]);
});
Then('every protected index is unchanged', async (world) => {
  const indexes = await world.read((s) => s.db.introspectIndexes());
  const protectedIndexes = await world.read((s) => s.fixture.protected);
  expect(
    indexes.filter((ix) =>
      protectedIndexes.some((original) => original.name === ix.name)
    )
  ).toEqual([...protectedIndexes]);
});
Then('no action targets a protected index', async (world) => {
  const targets = await world.read((s) =>
    present(s.report, 's.report').plan.actions.map((a) => a.name)
  );
  const protectedNames = await world.read((s) =>
    s.fixture.protected.map((ix) => ix.name)
  );
  expect(targets.filter((name) => protectedNames.includes(name))).toEqual([]);
});
Then('the database snapshot is unchanged', async (world) => {
  expect(await world.read(safetySnapshot)).toBe(
    await world.read((s) => s.before)
  );
});
Then('no write was attempted', async (world) => {
  expect(await world.read((s) => s.writes)).toEqual([]);
});
Then('no removal was attempted', async (world) => {
  expect(
    await world.read((s) => s.writes.filter((write) => write.kind === 'drop'))
  ).toEqual([]);
});
Then('the retirement window starts now', async (world) => {
  const meta = await world.read(async (s) =>
    (await s.db.readOwnedMeta()).find((m) => m.name === SAFETY_INDEX)
  );
  expect(meta?.deprecatedAt).toBe(await world.read((s) => s.clock.now()));
  const usage = await world.read((s) => s.db.readIndexUsage());
  expect(meta?.usageAtDeprecation).toBe(
    usage.find((u) => u.name === SAFETY_INDEX)?.scans
  );
});
Then('the owned index is not retiring', async (world) => {
  const metas = await world.read((s) => s.db.readOwnedMeta());
  expect(metas.find((m) => m.name === SAFETY_INDEX)?.deprecatedAt).toBeNull();
});
Then('the owned index is retiring', async (world) => {
  const metas = await world.read((s) => s.db.readOwnedMeta());
  expect(metas.find((m) => m.name === SAFETY_INDEX)?.deprecatedAt).toBe(0);
});
Then('the run reports unfinished work', async (world) => {
  expect(
    await world.read((s) => present(s.report, 's.report').remaining.length)
  ).toBeGreaterThan(0);
});
Then('the run has no unfinished work', async (world) => {
  expect(
    await world.read((s) => present(s.report, 's.report').remaining)
  ).toEqual([]);
});
Then(
  'the run does not report the interrupted action as completed',
  async (world) => {
    expect(
      await world.read((s) => present(s.report, 's.report').completed)
    ).toEqual([]);
  }
);
Then('exactly one valid desired index exists', async (world) => {
  const indexes = await world.read((s) => s.db.introspectIndexes());
  expect(indexes.filter((ix) => ix.isOwned)).toEqual([
    expect.objectContaining({ name: SAFETY_INDEX, isValid: true }),
  ]);
});
Then('both desired indexes are valid', async (world) => {
  const indexes = await world.read((s) => s.db.introspectIndexes());
  const owned = indexes.filter((ix) => ix.isOwned);
  expect(owned).toHaveLength(2);
  expect(owned.every((ix) => ix.isValid)).toBe(true);
});
Then('the run reports a deferred action with its reason', async (world) => {
  expect(
    await world.read((s) => present(s.report, 's.report').deferred)
  ).toHaveLength(1);
  expect(
    await world.read((s) => present(s.report, 's.report').notes)
  ).toContainEqual(expect.stringContaining('lock_timeout'));
  expect(
    await world.read((s) => present(s.report, 's.report').completed)
  ).toEqual([]);
});
Then('the run reports a failed action with its reason', async (world) => {
  expect(await world.read((s) => present(s.report, 's.report').failed)).toEqual(
    [expect.objectContaining({ reason: 'build rejected' })]
  );
  expect(
    await world.read((s) => present(s.report, 's.report').completed)
  ).toEqual([]);
});
Then('the run reports one completed action', async (world) => {
  expect(
    await world.read((s) => present(s.report, 's.report').completed)
  ).toHaveLength(1);
});
Then('the plan has {int} desired indexes', async (world, count: number) => {
  expect(
    await world.read((s) => present(s.plan, 's.plan').desired)
  ).toHaveLength(count);
});
Then(
  'the plan explains the exclusion as {string}',
  async (world, reason: string) => {
    expect(
      await world.read((s) => present(s.plan, 's.plan').skipped)
    ).toContainEqual(expect.objectContaining({ reason }));
  }
);
Then('the plan has no exclusions', async (world) => {
  expect(await world.read((s) => present(s.plan, 's.plan').skipped)).toEqual(
    []
  );
});
Then('the mixed reconciliation has converged', async (world) => {
  const indexes = await world.read((s) => s.db.introspectIndexes());
  const owned = indexes.filter((ix) => ix.isOwned);
  expect(owned.map((ix) => ix.columns[0]).sort()).toEqual([
    'body',
    'owner_id',
    'user_id',
  ]);
  expect(owned.every((ix) => ix.isValid)).toBe(true);
  const metas = await world.read((s) => s.db.readOwnedMeta());
  const retiring = metas.filter((m) => m.deprecatedAt !== null);
  expect(retiring).toHaveLength(1);
  expect(
    indexes.find((ix) => ix.name === present(retiring[0], 'retiring[0]').name)
      ?.columns
  ).toEqual(['body']);
  expect(
    await world.read((s) => present(s.report, 's.report').remaining)
  ).toEqual([]);
  expect(await world.read((s) => present(s.report, 's.report').failed)).toEqual(
    []
  );
});
Given(
  'the retiring author index has had no scans since retirement began 31 days ago',
  (world) => world.apply(selectSafetyFixture, 'expired retirement')
);
