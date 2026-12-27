import { assert } from '@platform/assert-shared/singleton';
import type { Topic } from '@platform/pubsub-shared/topic';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { schedulePipelinedCommit } from '@platform/sql-client-shared/interface';
import {
  prepareSqliteProgram,
  transactionPrograms,
} from '@platform/sql-client-shared/statements';
import type { QueryChannelsCtx } from '@platform/sync-engine-shared/queries-types';
import {
  subscribeTables,
  type TopicMap,
} from '@platform/sync-engine-shared/topic-map';
import {
  collectSubscribeHydrates,
  hasPendingMutations,
  readHeldTopics,
  type TableTopics,
} from './attach-push-held-rows';
import type { PushSubscriptions } from './push-subscriptions';
import type { ActiveSubscription } from './subscription-runtime';

export type HeldTopicProgram = {
  readonly module: string;
  readonly filter: boolean;
};

export type HeldTopicInput = {
  readonly kind: 'held-topics';
  readonly actorId: string;
  readonly tables: readonly string[];
  readonly changed: readonly string[] | null;
  readonly cached: readonly string[];
  readonly filter: boolean;
};

type Rules = {
  readonly topicMap: TopicMap;
  readonly dependencies: Readonly<Record<string, readonly string[]>>;
  readonly canSubscribe: (topic: Topic, ctx: QueryChannelsCtx) => boolean;
};

function affectedTables(input: HeldTopicInput, rules: Rules) {
  const all = subscribeTables(rules.topicMap);
  const sources = new Set<string>();
  const driving: string[] = [];
  const changed = input.changed === null ? null : new Set(input.changed);
  for (const table of input.tables) {
    assert.ok(all.has(table), 'Unknown held topic table');
    const dependencies = rules.dependencies[table] ?? [...all];
    if (
      changed &&
      input.cached.includes(table) &&
      !changed.has(table) &&
      !dependencies.some((name) => changed.has(name))
    )
      continue;
    driving.push(table);
    sources.add(table);
    for (const name of dependencies) sources.add(name);
  }
  return { driving, sources };
}

export async function runHeldTopicProgram(
  tx: SqlClient,
  input: HeldTopicInput,
  rules: Rules
) {
  assert.equals(input.kind, 'held-topics', 'Expected held topic input');
  assert.string(input.actorId, 'Held topics require an actor');
  if (await hasPendingMutations(tx)) return { pending: true };
  const selection = affectedTables(input, rules);
  const topics = await readHeldTopics(
    tx,
    rules.topicMap,
    input.actorId,
    selection
  );
  const ctx = { actorId: input.actorId };
  const updates = input.tables.map((table) => {
    const values = topics.get(table);
    if (!values) return null;
    return input.filter
      ? values.filter((topic) => rules.canSubscribe(topic, ctx))
      : values;
  });
  return { pending: false, updates };
}

function checkedTopics(
  input: HeldTopicInput,
  updates: unknown,
  previous: TableTopics
): TableTopics {
  if (!Array.isArray(updates) || updates.length !== input.tables.length)
    throw new Error('Invalid held topic update count');
  const next = new Map<string, readonly Topic[]>();
  for (const [i, table] of input.tables.entries()) {
    const value: unknown = updates[i];
    const cached = previous.get(table);
    if (
      value === null &&
      cached &&
      input.changed &&
      !input.changed.includes(table)
    ) {
      next.set(table, cached);
    } else if (
      Array.isArray(value) &&
      value.every((topic): topic is string => typeof topic === 'string')
    ) {
      next.set(table, value);
    } else {
      throw new Error('Invalid held topic update');
    }
  }
  return next;
}

async function tryHeldTopicProgram(
  db: SqlClient,
  module: string,
  input: HeldTopicInput,
  previous: TableTopics
): Promise<TableTopics | null | undefined> {
  await prepareSqliteProgram(db, module, {
    kind: 'prepare',
    target: 'held-topics',
  });
  return db.transaction(async (tx) => {
    const run = transactionPrograms.get(tx);
    if (!run) return undefined;
    const reply = await run({ module, input });
    schedulePipelinedCommit(tx);
    if (reply === null) return undefined;
    if (reply['pending'] === true) return null;
    if (reply['pending'] !== false)
      throw new Error('Invalid held topic response');
    return checkedTopics(input, reply['updates'], previous);
  }, 'read-only-snapshot');
}

export async function refreshHeldTopics(
  bag: PushSubscriptions,
  active: readonly ActiveSubscription[],
  actorId: string,
  {
    changed,
    previous,
  }: {
    readonly changed: ReadonlySet<string> | null;
    readonly previous: TableTopics;
  }
): Promise<TableTopics | null> {
  const { db, topicMap, queryRegistry, heldTopicProgram } = bag.options;
  const tables = collectSubscribeHydrates(
    active,
    queryRegistry,
    bag.subscribeTables
  );
  if (heldTopicProgram && tables.length) {
    const result = await tryHeldTopicProgram(
      db,
      heldTopicProgram.module,
      {
        kind: 'held-topics',
        actorId,
        tables,
        changed: changed === null ? null : [...changed],
        cached: [...previous.keys()],
        filter: heldTopicProgram.filter,
      },
      previous
    ).catch((error: unknown) => {
      if (
        error instanceof Error &&
        'code' in error &&
        error.code === 'E_TX_ABORTED'
      )
        return undefined;
      throw error;
    });
    if (result !== undefined) return result;
  }
  if (await hasPendingMutations(db)) return null;
  if (!topicMap || bag.disposed) return new Map();
  return readHeldTopics(db, topicMap, actorId, {
    driving: tables,
    sources: bag.subscribeTables,
  });
}
