import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import type { PubSubSessionRead } from '@product/app-module-shared/server';
import { guestActorSql } from '@product/auth-shared/anon-user-service';
import { prefetchMySpaceIds } from '@product/spaces-server/load-my-space-ids-sql';

const pending = new WeakMap<Pick<SqlClient, 'query'>, PubSubSessionRead>();

export function prefetchSpaceTopicIds(ctx: PubSubSessionRead): void {
  if (ctx.hasBearer) {
    pending.set(ctx.db, ctx);
    return;
  }
  prefetchMySpaceIds(ctx, guestActorSql(ctx.deviceId));
}

export function prefetchLinkedSpaceIds(
  tx: Pick<SqlClient, 'query'>,
  tokenHash: string,
  provider: string
): void {
  const ctx = pending.get(tx);
  if (ctx === undefined) return;
  pending.delete(tx);
  const actor = sql<{ readonly actor_id: string | null }>`
    SELECT CASE WHEN au.deleted_at IS NULL AND s.expires_at > ${new Date(ctx.nowMs).toISOString()}
      THEN au.id END AS actor_id
    FROM idp_sessions s
    INNER JOIN idp_users u ON u.id = s.user_id
    LEFT JOIN auth_external_accounts ea
      ON ea.provider = ${provider} AND ea.external_id = s.user_id
    LEFT JOIN auth_users au ON au.id = ea.user_id
    WHERE s.token_hash = ${tokenHash}
      AND s.deleted_at IS NULL AND u.deleted_at IS NULL
    ORDER BY s.id, ea.id, au.id
    LIMIT 1
  `;
  prefetchMySpaceIds(ctx, actor);
}
