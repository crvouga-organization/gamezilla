import type { SqlClient } from '@platform/sql-client-shared/interface';
import {
  getRequestReadScope,
  requestReadVersion,
} from '@platform/sql-client-shared/statement-cache';
import sql, { type Sql } from '@platform/sql-shared/sql';
import type {
  PubSubSessionRead,
  PubSubTopicCtx,
} from '@product/app-module-shared/server';
import { ownLiveSpaceIdsSql } from '@product/spaces-shared/actor-visible-spaces-sql';

type TopicRow = { readonly actor_id: string; readonly id: string | null };

const topicReads = new WeakMap<
  SqlClient,
  {
    readonly deviceId: string;
    readonly hasBearer: boolean;
    readonly current: () => boolean;
    readonly rows: Promise<readonly TopicRow[] | null>;
  }
>();

export function prefetchMySpaceIds(
  ctx: PubSubSessionRead,
  actor: Sql<{ readonly actor_id: string | null }>
): void {
  const { db, deviceId, hasBearer } = ctx;
  const scope = getRequestReadScope(db);
  if (scope === undefined) return;
  const spaces = requestReadVersion(scope, 'spaces');
  const members = requestReadVersion(scope, 'spaces_users');
  const live = ownLiveSpaceIdsSql(sql`(SELECT actor_id FROM topic_actor)`);
  const query = sql<TopicRow>`
    WITH topic_actor AS (
      SELECT candidate.actor_id FROM (${actor}) AS candidate
      WHERE candidate.actor_id IS NOT NULL
    ), live_rooms AS (${live})
    SELECT a.actor_id, r.id FROM topic_actor a
    LEFT JOIN live_rooms r ON TRUE
    ORDER BY r.changed_at DESC
  `;
  const rows = db.query(query).catch(() => null);
  topicReads.set(db, {
    deviceId,
    hasBearer,
    rows,
    current: () =>
      getRequestReadScope(db) === scope &&
      spaces === requestReadVersion(scope, 'spaces') &&
      members === requestReadVersion(scope, 'spaces_users'),
  });
}

function verifiedIds(
  rows: readonly TopicRow[] | null,
  actorId: string
): readonly string[] | undefined {
  if (rows === null || rows.length === 0) return undefined;
  const ids: string[] = [];
  for (const row of rows) {
    if (row.actor_id !== actorId) return undefined;
    if (row.id === null && rows.length === 1) return [];
    if (typeof row.id !== 'string' || row.id.length === 0) return undefined;
    ids.push(row.id);
  }
  return ids;
}

export async function loadTopicSpaceIds(
  ctx: PubSubTopicCtx
): Promise<readonly string[]> {
  const read = topicReads.get(ctx.db);
  topicReads.delete(ctx.db);
  if (
    read !== undefined &&
    read.deviceId === ctx.deviceId &&
    ctx.accountId === (read.hasBearer ? ctx.actorId : null)
  ) {
    const ids = verifiedIds(await read.rows, ctx.actorId);
    if (ids !== undefined && read.current()) return ids;
  }
  return new MySpaceIdsLoader(ctx.db).load(ctx.actorId);
}

export class MySpaceIdsLoader {
  constructor(private readonly db: SqlClient) {}

  async load(actorId: string): Promise<string[]> {
    const rows = await this.db.query(ownLiveSpaceIdsSql(actorId));
    return rows.map((row) => row.id).filter((id) => id.length > 0);
  }
}
