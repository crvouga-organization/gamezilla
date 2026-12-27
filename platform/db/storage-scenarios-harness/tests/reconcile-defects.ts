import {
  RECONCILE_TARGET,
  reconcileOnce,
  reconcileTarget,
} from '@platform/db-schema-harness/reconcile-world';
import { versionAt } from '@platform/db-schema-harness/reconcile-world-model';
import type { KnownDefect } from '@platform/exploratory-testing-shared/exploratory-suite';
import sql from '@platform/sql-shared/sql';

const skipsIndexesOnRetry: typeof reconcileOnce = (world, version) => {
  const target = versionAt(world, version);
  const { schema } = target;
  const chain = world.chain.with(version, {
    ...target,
    schema: {
      snapshot: schema.snapshot,
      _declared: { ...schema._declared, indexes: [] },
    },
  });
  return reconcileOnce({ ...world, chain }, version);
};

const clearsRowsOnRetry: typeof reconcileOnce = async (world, version) => {
  await reconcileOnce(world, version);
  await world.client.run(sql`DELETE FROM w`);
};

function defect(name: string, retry: typeof reconcileOnce): KnownDefect {
  return {
    name,
    breaks: 'reconcile.retryRestoresSchemaAndRows',
    faulty: reconcileTarget(`storage/reconcile@${name}`, retry),
    correct: RECONCILE_TARGET,
  };
}

export const RECONCILE_DEFECTS = [
  defect('skips-indexes-on-retry', skipsIndexesOnRetry),
  defect('clears-rows-on-retry', clearsRowsOnRetry),
];
