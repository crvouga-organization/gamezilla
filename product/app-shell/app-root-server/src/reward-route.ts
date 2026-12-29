import { createServiceRecorder } from '@platform/observability-shared/experience-metrics';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { numberedTransaction } from '@platform/sync-engine-server/numbered-transaction';
import { changesToOwners } from '@platform/sync-engine-shared/owner-changes';
import { requireRequestStore } from '@product/app-root-shared/request-scope';
import {
  mobileSeller,
  webSeller,
} from '@product/app-root-shared/reward-sellers';
import type { ApiHonoEnv } from '@product/auth-shared/api-hono-env';
import { appAuth } from '@product/auth-shared/auth-context';
import {
  ledgerTimeMs,
  sqlWindowStartIso,
  unitsSince,
} from '@product/permissions-shared/ledger-time';
import {
  begunGamesSql,
  eligibleRewardOwner,
  MATCH_REWARD,
  rewardRows,
} from '@product/permissions-shared/matched-game-allowance';
import {
  FREE_MATCHED_GAMES_PER_DAY,
  MATCHED_GAMES_PER_REWARD,
  PERMISSION_POLICY_VERSION,
} from '@product/permissions-shared/permission-policy';
import { Hono } from 'hono';
import { createKeyReader } from './admob';
import { admobNotification } from './admob-notification';
import { notifyUserChannels } from './notify-user-channels';

const DAY = 86_400_000;
const TICKET = 'game.matched.ad-ticket';
const LEDGER = ['permissions_quota_ledger'];
async function configuration() {
  const { secretStore } = requireRequestStore();
  const values = await secretStore.getOptionalMany([
    'ADSENSE_CLIENT_ID',
    'ADSENSE_H5_ENABLED',
    'ADS_ENABLED',
    'ADMOB_ANDROID_UNIT',
    'ADMOB_IOS_UNIT',
  ]);
  const get = (key: string) => values[key]?.readSecretValue().trim() ?? '';
  const unit = (key: string) => (mobileSeller(get(key)) ? get(key) : '');
  const client = get('ADSENSE_CLIENT_ID');
  const h5 = values['ADSENSE_H5_ENABLED']?.readSecretValue().trim();
  const webEnabled =
    h5 === 'true' || (h5 === undefined && get('ADS_ENABLED') === 'true');
  return {
    web: webEnabled && webSeller(client) ? client : '',
    android: unit('ADMOB_ANDROID_UNIT'),
    ios: unit('ADMOB_IOS_UNIT'),
  };
}

export async function issueRewardTicket(
  db: SqlTx,
  owner: string,
  now: number,
  request: string | { id: string; web: boolean }
) {
  const { id, web } =
    typeof request === 'string' ? { id: request, web: false } : request;
  const day = Math.floor(now / DAY) * DAY;
  const dayStartIso = sqlWindowStartIso(day);
  const [starts, rewards] = await Promise.all([
    db.query(begunGamesSql(owner, dayStartIso)),
    db.query(rewardRows(owner, dayStartIso)),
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
  event: { ticket: string; tid: string },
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
  const at = new Date(now).toISOString();
  const result = await db.run(sql`INSERT INTO permissions_quota_ledger
    (id, owner_id, quota, amount, idempotency_key, consumed_at, policy_version, created_at, updated_at)
    SELECT ${'google:' + event.tid}, owner_id, ${MATCH_REWARD}, ${MATCHED_GAMES_PER_REWARD},
      ${'ad-grant:' + event.ticket}, ${at},${PERMISSION_POLICY_VERSION},${at},${at}
    FROM permissions_quota_ledger WHERE id = ${event.ticket} AND quota = ${TICKET} AND deleted_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM permissions_quota_ledger AS grants WHERE grants.id = ${'google:' + event.tid})
    ON CONFLICT (owner_id,idempotency_key) DO NOTHING`);
  return result.changes === 1 ? ticket.owner_id : null;
}

async function takeRewardTicket(
  owner: string,
  now: number,
  options: { readonly web: boolean }
) {
  const { sqlClient, clock, createId } = requireRequestStore();
  const { result: ticket, numbers } = await numberedTransaction(
    sqlClient,
    (tx) => issueRewardTicket(tx, owner, now, { id: createId(), ...options }),
    {
      now: () => clock.now(),
      changed: (issued) => changesToOwners(issued ? [owner] : [], LEDGER),
    }
  );
  if (ticket)
    await notifyUserChannels([owner], 'matched-game-ticket', {
      tables: LEDGER,
      numbers,
    });
  return ticket;
}

export function createRewardApp() {
  const googleKeys = createKeyReader();
  return new Hono<ApiHonoEnv>()
    .get('/rewards/ready', async (c) => {
      const ready = await isReady(googleKeys);
      return c.json({ ready }, ready ? 200 : 503, {
        'Cache-Control': 'no-store',
      });
    })
    .post('/rewards/start', async (c) => {
      const { sqlClient: db, sessionAuth, clock } = requireRequestStore();
      const auth = appAuth(await sessionAuth.resolveAuthContext(db, c.req.raw));
      const now = clock.now();
      const owner = await eligibleRewardOwner(db, auth, now);
      if (!owner) return c.body(null, 403);
      const cfg = await configuration();
      const platform = c.req.query('platform') ?? 'web';
      if (platform !== 'web' && platform !== 'android' && platform !== 'ios')
        return c.body(null, 400);
      const placement = cfg[platform];
      if (!placement) return c.body(null, 503);
      const ticket = await takeRewardTicket(owner, now, {
        web: platform === 'web',
      });
      if (!ticket) return c.body(null, 409);
      return c.json({ ticket, placement }, 200, {
        'Cache-Control': 'no-store',
      });
    })
    .post('/rewards/web', async (c) => {
      const { sqlClient: db, sessionAuth, clock } = requireRequestStore();
      const auth = appAuth(await sessionAuth.resolveAuthContext(db, c.req.raw));
      const now = clock.now();
      const owner = await eligibleRewardOwner(db, auth, now);
      if (!owner || !(await configuration()).web) return c.body(null, 403);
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
    })
    .get(
      '/rewards/callback',
      admobNotification(configuration, googleKeys, creditReward)
    );
}

async function creditReward(event: { ticket: string; tid: string }) {
  const { sqlClient, clock } = requireRequestStore();
  const start = clock.now();
  let outcome: number | false = false;
  try {
    const { result: owner, numbers } = await numberedTransaction(
      sqlClient,
      (tx) => recordCompletion(tx, event, start),
      {
        now: () => clock.now(),
        changed: (credited) =>
          changesToOwners(credited ? [credited] : [], LEDGER),
      }
    );
    if (owner)
      await notifyUserChannels([owner], 'matched-game-reward', {
        tables: LEDGER,
        numbers,
      });
    if (owner !== undefined) outcome = clock.now() - start;
  } finally {
    if (!event.tid.startsWith('web:'))
      createServiceRecorder().record('matched-game-reward', outcome);
  }
}

async function isReady(googleKeys: ReturnType<typeof createKeyReader>) {
  const cfg = await configuration();
  if (!cfg.web || !cfg.android || !cfg.ios || cfg.android === cfg.ios)
    return false;
  try {
    return (await googleKeys()).size > 0;
  } catch {
    return false;
  }
}
