import { AsyncLocalStorage } from 'node:async_hooks';
import type { PubSub } from '@platform/pubsub-shared/interface';
import type { Topic } from '@platform/pubsub-shared/topic';
import { compareCheckpoint } from '@platform/sync-engine-shared/push-applied';
import { fanoutRowsWithinCap } from '@platform/sync-engine-shared/select-fanout-rows';
import type { PushMessage, QueryRow } from '@platform/sync-engine-shared/v2';

export type QueuedPushMessage = {
  readonly topic: Topic;
  readonly data: PushMessage;
};

type CoalesceScope = {
  readonly pubsub: PubSub;
  readonly byTopic: Map<Topic, PushMessage>;
  readonly labels: Set<string>;
};

const coalesceStore = new AsyncLocalStorage<CoalesceScope>();

function isNextSeq(first: string, second: string): boolean {
  try {
    return BigInt(second) === BigInt(first) + 1n;
  } catch {
    return false;
  }
}

function mergeTables(
  first: PushMessage,
  second: PushMessage
): readonly string[] | undefined {
  if (first.tables === undefined || second.tables === undefined) {
    return undefined;
  }
  return [...new Set([...first.tables, ...second.tables])].sort();
}

function hasUnimagedTable(message: PushMessage, table: string): boolean {
  if (message.rows?.[table] !== undefined) return false;
  return message.tables === undefined || message.tables.includes(table);
}

function mergeTableRows(
  older: readonly QueryRow[] | undefined,
  newer: readonly QueryRow[] | undefined
): QueryRow[] {
  const byId = new Map<string, QueryRow>();
  const keyless: QueryRow[] = [];
  for (const row of [...(older ?? []), ...(newer ?? [])]) {
    const id = row['id'];
    if (typeof id === 'string' && id.length > 0) {
      byId.set(id, row);
    } else {
      keyless.push(row);
    }
  }
  return [...byId.values(), ...keyless];
}

function mergeRows(
  first: PushMessage,
  second: PushMessage
): Readonly<Record<string, readonly QueryRow[]>> | undefined {
  const tables = new Set([
    ...Object.keys(first.rows ?? {}),
    ...Object.keys(second.rows ?? {}),
  ]);
  if (tables.size === 0) return undefined;
  const merged: Record<string, readonly QueryRow[]> = {};
  for (const table of tables) {
    if (hasUnimagedTable(first, table) || hasUnimagedTable(second, table)) {
      continue;
    }
    const rows = mergeTableRows(first.rows?.[table], second.rows?.[table]);
    if (rows.length > 0) merged[table] = rows;
  }
  if (Object.keys(merged).length === 0) return undefined;
  return fanoutRowsWithinCap(merged) ? merged : undefined;
}

function latestCheckpoint(
  first: string | undefined,
  second: string | undefined
): string | undefined {
  if (first === undefined) return second;
  if (second === undefined) return first;
  return compareCheckpoint(second, first) >= 0 ? second : first;
}

export function mergePushMessages(
  existing: PushMessage,
  incoming: PushMessage
): PushMessage {
  const ordered =
    compareCheckpoint(existing.pushSeq, incoming.pushSeq) <= 0
      ? ([existing, incoming] as const)
      : ([incoming, existing] as const);
  const [first, second] = ordered;
  const sameSeq = first.pushSeq === second.pushSeq;
  const contiguous = sameSeq || isNextSeq(first.pushSeq, second.pushSeq);
  const tables = mergeTables(first, second);
  const checkpoint = latestCheckpoint(first.checkpoint, second.checkpoint);
  const coversFromPushSeq = sameSeq
    ? (first.coversFromPushSeq ?? second.coversFromPushSeq)
    : contiguous
      ? (first.coversFromPushSeq ?? first.pushSeq)
      : undefined;
  const rows = contiguous ? mergeRows(first, second) : undefined;
  return {
    pushSeq: second.pushSeq,
    ...(coversFromPushSeq !== undefined && coversFromPushSeq !== second.pushSeq
      ? { coversFromPushSeq }
      : {}),
    ...(tables !== undefined && tables.length > 0 ? { tables } : {}),
    ...(rows !== undefined ? { rows } : {}),
    ...(checkpoint !== undefined ? { checkpoint } : {}),
  };
}

export function bufferCoalescedPushes(
  messages: readonly QueuedPushMessage[],
  label: string
): boolean {
  const scope = coalesceStore.getStore();
  if (scope === undefined) return false;
  if (label.length > 0) scope.labels.add(label);
  for (const { topic, data } of messages) {
    const previous = scope.byTopic.get(topic);
    scope.byTopic.set(
      topic,
      previous === undefined ? data : mergePushMessages(previous, data)
    );
  }
  return true;
}

export async function runWithCoalescedPushes(
  pubsub: PubSub | undefined,
  flush: (
    pubsub: PubSub,
    messages: readonly QueuedPushMessage[],
    label: string
  ) => Promise<void>,
  work: () => Promise<void>
): Promise<void> {
  if (pubsub === undefined || coalesceStore.getStore() !== undefined) {
    await work();
    return;
  }
  const scope: CoalesceScope = {
    pubsub,
    byTopic: new Map(),
    labels: new Set(),
  };
  let workError: { readonly value: unknown } | undefined;
  try {
    await coalesceStore.run(scope, work);
  } catch (error: unknown) {
    workError = { value: error };
  }
  if (scope.byTopic.size > 0) {
    const merged: QueuedPushMessage[] = [...scope.byTopic.entries()].map(
      ([topic, data]) => ({ topic, data })
    );
    const label =
      scope.labels.size > 0 ? [...scope.labels].join('+') : 'coalesced';
    await flush(scope.pubsub, merged, label);
  }
  if (workError !== undefined) throw workError.value;
}
