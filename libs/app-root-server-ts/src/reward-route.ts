import { requireRequestStore } from '@libs/app-root-shared-ts/request-scope';
import type { ApiHonoEnv } from '@libs/auth-shared-ts/api-hono-env';
import { appAuth } from '@libs/auth-shared-ts/auth-context';
import {
  ledgerTimeMs,
  unitsSince,
} from '@libs/permissions-shared-ts/ledger-time';
import {
  begunGamesSql,
  eligibleRewardOwner,
  MATCH_REWARD,
  rewardRows,
} from '@libs/permissions-shared-ts/matched-game-allowance';
import {
  FREE_MATCHED_GAMES_PER_DAY,
  MATCHED_GAMES_PER_REWARD,
  PERMISSION_POLICY_VERSION,
} from '@libs/permissions-shared-ts/permission-policy';
import { createServiceRecorder } from '@pkgs/observability-root-shared-ts/experience-metrics';
import type { SqlTx } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { type Context, Hono } from 'hono';
import {
  createGoogleKeyLoader,
  type RewardCompletionEvent,
  rewardConfiguration,
  verifiedCompletion,
} from './admob-verification';
import { notifyUserChannels } from './notify-user-channels';
import { createRewardCallbackHandler } from './reward-callback-route';

export { verifiedCompletion };

const DAY = 86_400_000;
const TICKET = 'game.matched.ad-ticket';

export async function issueRewardTicket(
  db: SqlTx,
  owner: string,
  now: number,
  request: string | { id: string; web: boolean }
) {
  const { id, web } =
    typeof request === 'string' ? { id: request, web: false } : request;
  const day = Math.floor(now / DAY) * DAY;
  const [starts, rewards] = await Promise.all([
    db.query(begunGamesSql(owner)),
    db.query(rewardRows(owner)),
  ]);
  const used = starts.filter(
    (row) => ledgerTimeMs(row.created_at) >= day
  ).length;
  const earned = unitsSince(rewards, day);
  if ((web && earned > 0) || used < FREE_MATCHED_GAMES_PER_DAY + earned)
    return null;
  const slot = `ad-ticket:${day}:${earned}`;
  const at = new Date(now).toISOString();
  await db.run(sql`INSERT INTO permissions_quota_ledger
    (id, owner_id, quota, amount, idempotency_key, consumed_at, policy_version, created_at, updated_at)
    VALUES (${id},${owner},${TICKET},0,${slot},${at},${PERMISSION_POLICY_VERSION},${at},${at})
    ON CONFLICT (owner_id,idempotency_key) DO NOTHING`);
  const [row] = await db.query(sql<{
    id: string;
  }>`SELECT id FROM permissions_quota_ledger
    WHERE owner_id = ${owner} AND quota = ${TICKET} AND idempotency_key = ${slot} AND deleted_at IS NULL`);
  return row?.id ?? null;
}

export async function recordCompletion(
  db: SqlTx,
  event: RewardCompletionEvent,
  now: number
) {
  const [ticket] = await db.query(sql<{
    owner_id: string;
    consumed_at: string;
  }>`SELECT owner_id, consumed_at FROM permissions_quota_ledger
    WHERE id = ${event.ticket} AND quota = ${TICKET} AND deleted_at IS NULL`);
  if (
    !ticket ||
    Math.floor(ledgerTimeMs(ticket.consumed_at) / DAY) !== Math.floor(now / DAY)
  )
    return undefined;
  const grantId = 'google:' + event.tid;
  const grantKey = 'ad-grant:' + event.ticket;
  const at = new Date(now).toISOString();
  const result = await db.run(sql`INSERT INTO permissions_quota_ledger
    (id, owner_id, quota, amount, idempotency_key, consumed_at, policy_version, created_at, updated_at)
    SELECT ${grantId}, src.owner_id, ${MATCH_REWARD}, ${MATCHED_GAMES_PER_REWARD},
      ${grantKey}, ${at}, ${PERMISSION_POLICY_VERSION}, ${at}, ${at}
    FROM permissions_quota_ledger AS src
    WHERE src.id = ${event.ticket} AND src.quota = ${TICKET} AND src.deleted_at IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM permissions_quota_ledger AS dup
        WHERE dup.id = ${grantId}
      )
    ON CONFLICT (owner_id, idempotency_key) DO NOTHING`);
  return result.changes === 1 ? ticket.owner_id : null;
}

async function creditReward(event: RewardCompletionEvent): Promise<void> {
  const { sqlClient, clock } = requireRequestStore();
  const start = clock.now();
  let outcome: number | false = false;
  try {
    const owner = await recordCompletion(sqlClient, event, start);
    if (owner) {
      await notifyUserChannels([owner], 'matched-game-reward', {
        tables: ['permissions_quota_ledger'],
      });
    }
    if (owner !== undefined) outcome = clock.now() - start;
  } finally {
    if (!event.tid.startsWith('web:'))
      createServiceRecorder().record('matched-game-reward', outcome);
  }
}

async function handleReady(
  c: Context<ApiHonoEnv>,
  loadKeys: () => Promise<Map<string, string>>
): Promise<Response> {
  const cfg = await rewardConfiguration();
  const ready = Boolean(
    cfg.web &&
      cfg.android &&
      cfg.ios &&
      cfg.android !== cfg.ios &&
      (await loadKeys()).size
  );
  return c.json({ ready }, ready ? 200 : 503, {
    'Cache-Control': 'no-store',
  });
}

async function handleStart(c: Context<ApiHonoEnv>): Promise<Response> {
  const { sqlClient: db, sessionAuth, clock, createId } = requireRequestStore();
  const auth = appAuth(await sessionAuth.resolveAuthContext(db, c.req.raw));
  const now = clock.now();
  const owner = await eligibleRewardOwner(db, auth, now);
  if (!owner) return c.body(null, 403);
  const cfg = await rewardConfiguration();
  const platform = c.req.query('platform') ?? 'web';
  if (platform !== 'web' && platform !== 'android' && platform !== 'ios')
    return c.body(null, 400);
  const placement = cfg[platform];
  if (!placement) return c.body(null, 503);
  const ticket = await issueRewardTicket(db, owner, now, {
    id: createId(),
    web: platform === 'web',
  });
  if (!ticket) return c.body(null, 409);
  return c.json({ ticket, placement }, 200, { 'Cache-Control': 'no-store' });
}

async function handleWebClaim(c: Context<ApiHonoEnv>): Promise<Response> {
  const { sqlClient: db, sessionAuth, clock } = requireRequestStore();
  const auth = appAuth(await sessionAuth.resolveAuthContext(db, c.req.raw));
  const now = clock.now();
  const owner = await eligibleRewardOwner(db, auth, now);
  if (!owner || !(await rewardConfiguration()).web) return c.body(null, 403);
  const ticket = await c.req.text();
  const slot = 'ad-ticket:' + Math.floor(now / DAY) * DAY + ':0';
  const [row] = await db.query(
    sql<{
      id: string;
    }>`SELECT id FROM permissions_quota_ledger WHERE owner_id=${owner} AND quota=${TICKET} AND idempotency_key=${slot} AND deleted_at IS NULL`
  );
  if (!row || row.id !== ticket) return c.body(null, 403);
  await creditReward({ ticket, tid: 'web:' + ticket });
  return c.body(null, 204);
}

export function createRewardApp() {
  const loadKeys = createGoogleKeyLoader();
  return new Hono<ApiHonoEnv>()
    .get('/rewards/ready', (c) => handleReady(c, loadKeys))
    .post('/rewards/start', handleStart)
    .post('/rewards/web', handleWebClaim)
    .get(
      '/rewards/callback',
      createRewardCallbackHandler({ loadKeys, reconcile: creditReward })
    );
}
