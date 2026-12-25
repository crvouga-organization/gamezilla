import { assert } from '@platform/assert-shared/singleton';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type {
  MutationEnv,
  MutationRegistry,
} from '@platform/sync-engine-shared/mutations-types';
import { withFrameworkMutations } from '@platform/sync-engine-shared/with-framework-mutations';
import {
  applyFullMerge,
  applyRowImages,
  reapplyPendingAfterWipe,
} from './merge';
import type { MergeProgramInput } from './merge-program';
import { isOptimisticPeerCacheKnownEmpty } from './optimistic-peer-rows';
import { createTableChangeBus } from './table-change-bus';

type ReplayContext = {
  readonly registry: MutationRegistry;
  readonly services: Pick<MutationEnv, 'turnGames' | 'contentRules'>;
};

// The owner already holds BEGIN. Use a fresh cache identity per invocation:
// schema changes and peer markers can be written by other tabs between calls.
function transactionView(tx: SqlClient): SqlClient {
  const view: SqlClient = {
    connect: async () => {},
    disconnect: async () => {},
    prepare: (q) => tx.prepare(q),
    run: (q) => tx.run(q),
    query: (q) => tx.query(q),
    transaction: async (fn) => fn(view),
  };
  return view;
}

export async function runMergeProgram(
  tx: SqlClient,
  input: MergeProgramInput,
  createId: () => string,
  load: (gamesLoaded: boolean) => Promise<ReplayContext>
) {
  assert.nonEmptyString(input.clientId, 'Merge program requires a client id');
  assert.string(input.identity.deviceId, 'Merge program requires a device id');
  const db = transactionView(tx);
  const bus = createTableChangeBus();
  const changed = new Set<string>();
  bus.subscribe((tables) => {
    for (const table of tables) changed.add(table);
  });
  const env: MutationEnv = {
    ...input.identity,
    now: () => new Date(input.nowIso),
    createId,
  };
  const registry = async () => {
    const context = await load(input.gamesLoaded);
    Object.assign(env, context.services);
    return withFrameworkMutations(context.registry);
  };
  const deps = { db, bus, registry, env, clientId: input.clientId };
  const { work } = input;
  let rebased = false;
  let outcome: 'applied' | 'stale' = 'applied';
  switch (work.kind) {
    case 'full':
      outcome = await applyFullMerge(deps, {
        ...work.input,
        onRebasedPending: () => {
          rebased = true;
        },
      });
      break;
    case 'images':
      outcome = await applyRowImages(deps, work.tables, work.push);
      break;
    case 'wipe':
      await reapplyPendingAfterWipe(deps, work.replay);
      break;
    default:
      throw new Error('Unknown merge program');
  }
  return {
    outcome,
    rebased,
    changed: [...changed],
    peerEmpty: isOptimisticPeerCacheKnownEmpty(db),
  };
}
