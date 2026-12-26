import { assert } from '@platform/assert-shared/singleton';
import type {
  ProgramResult,
  SqlClient,
} from '@platform/sql-client-shared/interface';
import type {
  MutationEnv,
  MutationRegistry,
} from '@platform/sync-engine-shared/mutations-types';
import { withFrameworkMutations } from '@platform/sync-engine-shared/with-framework-mutations';
import {
  clearLocalCache,
  getLocalSchemaTargetVersion,
  type LocalDomainSchema,
  migrateLocalSchema,
} from './local-schema-migrate';
import {
  applyFullMerge,
  applyRowImages,
  denyScope,
  reapplyPendingAfterWipe,
} from './merge';
import type { MergeProgramInput } from './merge-preparation';
import { isOptimisticPeerCacheKnownEmpty } from './optimistic-peer-rows';
import { applyResultSnapshotTx, SNAPSHOT_TABLES } from './result-merge';
import { createTableChangeBus } from './table-change-bus';

type ReplayContext = {
  readonly registry: MutationRegistry;
  readonly services: Pick<MutationEnv, 'turnGames' | 'contentRules'>;
};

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

async function runResult(
  tx: SqlClient,
  work: Extract<MergeProgramInput['work'], { kind: 'result' }>,
  now: () => Date
) {
  const evicted = await applyResultSnapshotTx(
    tx,
    {
      ...work.input,
      isCurrent: () => true,
      pinned: () => new Set(work.pinned),
    },
    now
  );
  return {
    outcome: evicted === undefined ? 'stale' : 'applied',
    rebased: false,
    changed: SNAPSHOT_TABLES,
    peerEmpty: false,
    evicted,
  };
}

function mergeReply(
  db: SqlClient,
  changed: ReadonlySet<string>,
  outcome: 'applied' | 'stale',
  rebased: boolean
) {
  return {
    outcome,
    rebased,
    changed: [...changed],
    peerEmpty: isOptimisticPeerCacheKnownEmpty(db),
  };
}

export async function runMergeProgram(
  tx: SqlClient,
  input: MergeProgramInput,
  createId: () => string,
  load: (gamesLoaded: boolean) => Promise<ReplayContext>
) {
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
  const { work } = input;
  if (work.kind === 'result') return runResult(db, work, env.now);
  if (work.kind === 'deny') {
    await denyScope({ db, bus, env }, work.args);
    return mergeReply(db, changed, 'applied', false);
  }
  assert.nonEmptyString(input.clientId, 'Replay requires a client id');
  const registry = async () => {
    const context = await load(input.gamesLoaded);
    Object.assign(env, context.services);
    return withFrameworkMutations(context.registry);
  };
  const deps = { db, bus, registry, env, clientId: input.clientId };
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
  return mergeReply(db, changed, outcome, rebased);
}

export async function runLocalSchemaProgram(
  tx: SqlClient,
  input: MergeProgramInput,
  schema: LocalDomainSchema,
  replay: (
    tx: SqlClient,
    input: MergeProgramInput
  ) => Promise<ProgramResult | null>
) {
  const { work } = input;
  assert.ok(
    work.kind === 'schema' &&
      (work.action === 'migrate' || work.action === 'clear') &&
      work.targetVersion === getLocalSchemaTargetVersion(),
    'Invalid local schema program request'
  );
  assert.nonEmptyString(input.clientId, 'Local schema requires a client id');
  const db = transactionView(tx);
  if (work.action === 'clear') await clearLocalCache(db, schema);
  const needsReplay =
    work.action === 'clear' || (await migrateLocalSchema(db, schema));
  const result = needsReplay
    ? await replay(tx, { ...input, work: { kind: 'wipe', replay: 'marked' } })
    : { outcome: 'applied', rebased: false, peerEmpty: false, changed: [] };
  assert.defined(result, 'Local schema replay must complete before commit');
  return { ...result, action: work.action, targetVersion: work.targetVersion };
}
