import { assert } from '@platform/assert-shared/singleton';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { Sql } from '@platform/sql-shared/sql';
import sql, { bulk, join } from '@platform/sql-shared/sql';
import { querySqlChunks } from '@platform/sql-shared/sql-batches';
import { compareCheckpoint } from '@platform/sync-engine-shared/push-applied';
import type { QueryRegistry } from '@platform/sync-engine-shared/queries-types';
import { isResultQuery } from '@platform/sync-engine-shared/queries-types';
import type { MutationBatchResponse } from '@platform/sync-engine-shared/v2';
import type { SavedChange } from './subscription-pending';

const NAMES_PER_READ = 200;
const NAMES_PER_WRITE = 100;

export type ScopeOfQuery = {
  readonly scope: string;
  readonly queryName?: string | undefined;
};

export type Held = {
  readonly checkpoint: string | null;
  readonly changedUnloaded: string | null;
  readonly awaitsReread?: true;
  readonly bookmark?: string;
};

export type Answer = {
  readonly checkpoint: string;
  readonly heldWhenAsked?: Held | undefined;
  readonly askedFrom?: string | undefined;
};

export type RowPush = {
  readonly checkpoint?: string | undefined;
  readonly topic: string;
  readonly pushSeq: string;
  readonly holdsAllUpTo?: string | undefined;
  readonly scopes: readonly ScopeOfQuery[];
  readonly rowScopes: ReadonlySet<string>;
};

const SAVED_SINCE_READ = 'saved-since-read';

const unloadedRowOf = (queryName: string): string => `unloaded:${queryName}`;

export async function readHeld(
  db: SqlClient,
  asked: readonly ScopeOfQuery[]
): Promise<ReadonlyMap<string, Held>> {
  const names = new Set(
    asked.flatMap(({ scope, queryName }) =>
      queryName === undefined ? [scope] : [scope, unloadedRowOf(queryName)]
    )
  );
  const rows = await querySqlChunks([...names], NAMES_PER_READ, (chunk) =>
    db.query(sql<{
      scope_hash: string;
      last_checkpoint: string | null;
      last_hash: string | null;
      last_bookmark: string | null;
    }>`
      SELECT scope_hash, last_checkpoint, last_hash, last_bookmark
      FROM sync_engine_scope_meta
      WHERE scope_hash IN (${join(chunk.map((name) => sql`${name}`))})
    `)
  );
  const stored = new Map(rows.map((row) => [row.scope_hash, row]));
  return new Map(
    asked.map(({ scope, queryName }) => {
      const checkpoint = stored.get(scope)?.last_checkpoint ?? null;
      const changedUnloaded =
        stored.get(unloadedRowOf(queryName ?? ''))?.last_hash ?? null;
      const bookmark = stored.get(scope)?.last_bookmark ?? null;
      const mark =
        checkpoint === null ? changedUnloaded : stored.get(scope)?.last_hash;
      return [
        scope,
        {
          checkpoint,
          changedUnloaded,
          ...(mark?.startsWith(SAVED_SINCE_READ) === true
            ? { awaitsReread: true }
            : {}),
          ...(bookmark === null ? {} : { bookmark }),
        },
      ];
    })
  );
}

const NOTHING_HELD: Held = { checkpoint: null, changedUnloaded: null };

export async function readHeldOf(
  db: SqlClient,
  scope: string,
  queryName?: string
): Promise<Held> {
  const held = await readHeld(db, [{ scope, queryName }]);
  return held.get(scope) ?? NOTHING_HELD;
}

export function isOutdated(answer: Answer, held: Held): boolean {
  if (answer.askedFrom !== undefined && answer.askedFrom !== held.bookmark)
    return true;
  const asked = answer.heldWhenAsked;
  if (asked !== undefined)
    return (
      held.checkpoint !== asked.checkpoint ||
      (held.checkpoint === null &&
        held.changedUnloaded !== asked.changedUnloaded)
    );
  return (
    held.checkpoint !== null &&
    compareCheckpoint(answer.checkpoint, held.checkpoint) <= 0
  );
}

export function movedPast(checkpoint: string, held: string | null): string {
  if (held === null || compareCheckpoint(checkpoint, held) > 0)
    return checkpoint;
  return /^\d+$/.test(held) ? (BigInt(held) + 1n).toString() : checkpoint;
}

export type PushTarget = {
  readonly overtaken: boolean;
  readonly checkpoint: string | undefined;
  readonly unloaded: readonly string[];
  readonly behindScopes: readonly string[];
};

function behindScopeHashes(
  scopes: readonly ScopeOfQuery[],
  held: ReadonlyMap<string, Held>,
  checkpoint: string | undefined
): readonly string[] {
  if (checkpoint === undefined) return [];
  const behind = scopes
    .filter(({ scope }) => {
      const current = held.get(scope)?.checkpoint ?? null;
      return current === null || compareCheckpoint(checkpoint, current) > 0;
    })
    .map(({ scope }) => scope);
  return [...new Set(behind)];
}

function unloadedPushOvertaken(held: Held | undefined, push: RowPush): boolean {
  const mark = held?.changedUnloaded;
  if (mark === undefined || mark === null) return false;
  const prefix = `${push.topic}#`;
  if (!mark.startsWith(prefix)) return false;
  const seenSeq = mark.slice(prefix.length);
  if (!/^\d+$/.test(seenSeq)) return false;
  return compareCheckpoint(seenSeq, push.pushSeq) >= 0;
}

function unloadedPushOvertakenFor(
  push: RowPush,
  held: ReadonlyMap<string, Held>
): boolean {
  return push.scopes.some((query) =>
    unloadedPushOvertaken(held.get(query.scope), push)
  );
}

export async function readPushTarget(
  tx: SqlClient,
  push: RowPush
): Promise<PushTarget> {
  const [positions, held] = await Promise.all([
    readPushPositions(tx, [push.topic]),
    readHeld(tx, push.scopes),
  ]);
  const position = positions.get(push.topic);
  const upTo = push.holdsAllUpTo;
  const isBehind = ({ scope }: ScopeOfQuery): boolean => {
    const reached = held.get(scope)?.checkpoint ?? null;
    return (
      upTo !== undefined &&
      reached !== null &&
      push.rowScopes.has(scope) &&
      compareCheckpoint(upTo, reached) < 0
    );
  };
  const unloaded = push.scopes.flatMap(({ scope, queryName }) =>
    queryName !== undefined && (held.get(scope)?.checkpoint ?? null) === null
      ? [queryName]
      : []
  );
  const own = push.checkpoint;
  const checkpoint =
    own === undefined
      ? undefined
      : [...push.rowScopes].reduce(
          (raised, scope) =>
            movedPast(raised, held.get(scope)?.checkpoint ?? null),
          own
        );
  return {
    checkpoint,
    behindScopes: behindScopeHashes(push.scopes, held, checkpoint),
    overtaken:
      (position !== undefined &&
        compareCheckpoint(push.pushSeq, position) <= 0) ||
      unloadedPushOvertakenFor(push, held) ||
      push.scopes.some(
        (query) =>
          isBehind(query) ||
          (push.rowScopes.has(query.scope) &&
            held.get(query.scope)?.awaitsReread === true)
      ),
    unloaded: [...new Set(unloaded)],
  };
}

export function startOutdateAnswersBefore(
  tx: SqlClient,
  push: RowPush | undefined,
  target: PushTarget | undefined,
  nowIso: string
): Promise<unknown>[] {
  if (push === undefined || target?.checkpoint === undefined) return [];
  const pending: Promise<unknown>[] = [];
  const scopes = target.behindScopes;
  const scopeChunks = Math.ceil(scopes.length / NAMES_PER_READ);
  for (let index = 0; index < scopeChunks; index += 1) {
    const chunk = scopes.slice(
      index * NAMES_PER_READ,
      (index + 1) * NAMES_PER_READ
    );
    pending.push(
      tx.run(sql`
        UPDATE sync_engine_scope_meta
        SET last_checkpoint = ${target.checkpoint}, updated_at = ${nowIso}
        WHERE scope_hash IN (${join(chunk.map((scope) => sql`${scope}`))})
          AND deleted_at IS NULL
      `)
    );
  }
  const change = `${push.topic}#${push.pushSeq}`;
  const unloaded = target.unloaded;
  const unloadedChunks = Math.ceil(unloaded.length / NAMES_PER_WRITE);
  for (let index = 0; index < unloadedChunks; index += 1) {
    const names = unloaded.slice(
      index * NAMES_PER_WRITE,
      (index + 1) * NAMES_PER_WRITE
    );
    pending.push(tx.run(outdateFirstAnswers(names, change, nowIso)));
  }
  return pending;
}

async function readPushPositions(
  db: SqlClient,
  topics: readonly string[]
): Promise<ReadonlyMap<string, string>> {
  const rows = await querySqlChunks(topics, NAMES_PER_READ, (chunk) =>
    db.query(sql<{ topic: string; last_push_seq: string }>`
      SELECT topic, last_push_seq FROM sync_engine_push_applied
      WHERE topic IN (${join(chunk)}) AND deleted_at IS NULL
    `)
  );
  return new Map(rows.map((row) => [row.topic, row.last_push_seq]));
}

function outdateFirstAnswers(
  queryNames: readonly string[],
  change: string,
  nowIso: string
): Sql<unknown> {
  assert.ok(
    queryNames.length > 0 && queryNames.length <= NAMES_PER_WRITE,
    'one statement outdates the first answers of 1 to 100 queries'
  );
  return sql`
    INSERT INTO sync_engine_scope_meta (
      id, scope_hash, last_hash, created_at, updated_at
    )
    VALUES ${bulk(
      queryNames.map((name) => [
        unloadedRowOf(name),
        unloadedRowOf(name),
        change,
        nowIso,
        nowIso,
      ])
    )}
    ON CONFLICT (id) DO UPDATE SET
      last_hash = excluded.last_hash,
      updated_at = excluded.updated_at
  `;
}

export type AcknowledgedChange = {
  readonly id: string;
  readonly at: string;
  readonly repeated: boolean;
  readonly topics: ReadonlySet<string> | null;
};

export function acknowledgedChange(
  ids: readonly string[],
  result: Pick<
    MutationBatchResponse,
    'verdicts' | 'repeated' | 'topicPushSeqs'
  >,
  nowIso: string
): AcknowledgedChange | null {
  if (result.verdicts.every(({ status }) => status === 'rejected')) return null;
  const { repeated: isRepeated = false, topicPushSeqs: numbers } = result;
  const topics =
    isRepeated || numbers === undefined ? null : new Set(Object.keys(numbers));
  return {
    id: ids.at(-1) ?? nowIso,
    at: nowIso,
    repeated: topics === null,
    topics,
  };
}

export function outdateEarlierAnswers(
  registry: QueryRegistry | undefined,
  { tables: written, untouched }: SavedChange,
  change: AcknowledgedChange
): readonly Sql<unknown>[] {
  if (written !== null && written.size === 0) return [];
  const names = Object.entries(registry ?? {})
    .filter(([name, query]) => {
      if (untouched.has(name)) return false;
      const sources = isResultQuery(query) ? query.sources : query.hydrates;
      return (
        written === null ||
        sources.length === 0 ||
        sources.some((table) => written.has(table))
      );
    })
    .map(([name]) => name);
  if (names.length === 0) return [];
  return [
    sql`
      UPDATE sync_engine_scope_meta
      SET last_checkpoint = CAST(CAST(last_checkpoint AS BIGINT) + 1 AS TEXT)
        ${change.repeated ? sql`, last_hash = ${SAVED_SINCE_READ}` : sql``}
      WHERE last_checkpoint IS NOT NULL
        AND scope_hash IN (
          SELECT scope_hash FROM sync_engine_query_snapshots
          WHERE query_name IN (${join(names.map((name) => sql`${name}`))})
        )
    `,
    ...names.flatMap((_, first) =>
      first % NAMES_PER_WRITE === 0
        ? [
            outdateFirstAnswers(
              names.slice(first, first + NAMES_PER_WRITE),
              change.repeated ? `${SAVED_SINCE_READ}:${change.id}` : change.id,
              change.at
            ),
          ]
        : []
    ),
  ];
}

export async function touchScopeMeta(
  tx: SqlClient,
  input: {
    readonly scopeHash: string;
    readonly checkpoint: string;
    readonly hash: string;
    readonly stamp?: string | undefined;
    readonly bookmark?: string | undefined;
  },
  now: () => Date
): Promise<void> {
  const nowIso = now().toISOString();
  await tx.run(sql`
    INSERT INTO sync_engine_scope_meta (
      id, scope_hash, last_active_at, last_checkpoint, last_hash, last_stamp,
      last_bookmark, created_at, updated_at, deleted_at
    )
    VALUES (
      ${input.scopeHash},
      ${input.scopeHash},
      ${nowIso},
      ${input.checkpoint},
      ${input.hash},
      ${input.stamp ?? null},
      ${input.bookmark ?? null},
      ${nowIso},
      ${nowIso},
      ${null}
    )
    ON CONFLICT (id) DO UPDATE SET
      last_checkpoint = excluded.last_checkpoint,
      last_hash = excluded.last_hash,
      last_stamp = excluded.last_stamp,
      last_bookmark = excluded.last_bookmark,
      last_active_at = excluded.last_active_at,
      updated_at = excluded.updated_at,
      deleted_at = NULL
  `);
}

export function forgetBookmarks(): Sql<unknown> {
  return sql`
    UPDATE sync_engine_scope_meta
    SET last_bookmark = NULL, last_hash = NULL, last_stamp = NULL
    WHERE last_bookmark IS NOT NULL
  `;
}
