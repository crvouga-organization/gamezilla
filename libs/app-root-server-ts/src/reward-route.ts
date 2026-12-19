import { verify } from 'node:crypto';
import { requireRequestStore } from '@libs/app-root-shared-ts/request-scope';
import {
  mobileSeller,
  webSeller,
} from '@libs/app-root-shared-ts/reward-sellers';
import type { ApiHonoEnv } from '@libs/auth-shared-ts/api-hono-env';
import { appAuth } from '@libs/auth-shared-ts/auth-context';
import { MultiplayerGameRepository } from '@libs/game-matchmaking-shared-ts/game-repository';
import {
  ledgerTimeMs,
  unitsSince,
} from '@libs/permissions-shared-ts/ledger-time';
import {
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
import { Hono } from 'hono';
import { notifyUserChannels } from './notify-user-channels';

const DAY = 86_400_000;
const TICKET = 'game.matched.ad-ticket';
async function configuration() {
  const { secretStore } = requireRequestStore();
  const values = await secretStore.getOptionalMany([
    'ADSENSE_CLIENT_ID',
    'ADSENSE_H5_ENABLED',
    'ADMOB_ANDROID_UNIT',
    'ADMOB_IOS_UNIT',
  ]);
  const get = (key: string) => values[key]?.readSecretValue().trim() ?? '';
  const unit = (key: string) => (mobileSeller(get(key)) ? get(key) : '');
  const client = get('ADSENSE_CLIENT_ID');
  return {
    web:
      get('ADSENSE_H5_ENABLED') === 'true' && webSeller(client) ? client : '',
    android: unit('ADMOB_ANDROID_UNIT'),
    ios: unit('ADMOB_IOS_UNIT'),
  };
}

let cached: { until: number; keys: Map<string, string> } | undefined;
async function googleKeys() {
  const { http, clock } = requireRequestStore();
  if (cached && cached.until > clock.now()) return cached.keys;
  const response = await http.fetch(
    'https://www.gstatic.com/admob/reward/verifier-keys.json',
    { redirect: 'error', signal: AbortSignal.timeout(4000) }
  );
  if (!response.ok) throw new Error('AdMob keys unavailable');
  const data: unknown = await response.json();
  const keys = new Map<string, string>();
  if (
    data &&
    typeof data === 'object' &&
    'keys' in data &&
    Array.isArray(data.keys)
  )
    for (const item of data.keys) {
      if (
        item &&
        typeof item === 'object' &&
        'keyId' in item &&
        'pem' in item &&
        typeof item.keyId === 'number' &&
        typeof item.pem === 'string'
      )
        keys.set(String(item.keyId), item.pem);
    }
  if (!keys.size) throw new Error('Empty AdMob keys');
  cached = { keys, until: clock.now() + 3600000 };
  return keys;
}

export async function verifiedCompletion(
  raw: string,
  units: string[],
  load = googleKeys
) {
  const parts = /^(.+)&signature=([\w=-]+)&key_id=(\d+)$/.exec(raw);
  if (!parts?.[1] || !parts[2] || !parts[3]) return null;
  const q = new URLSearchParams(parts[1]);
  const ticket = q.get('custom_data') ?? '';
  const tid = q.get('transaction_id') ?? '';
  const unit = q.get('ad_unit');
  if (
    new Set(q.keys()).size !== q.size ||
    q.has('signature') ||
    q.has('key_id') ||
    !unit ||
    !units.some((id) => mobileSeller(id) && id.split('/')[1] === unit) ||
    !/^[-\da-f]{36}$/i.test(ticket) ||
    !/^[-\w]{1,128}$/.test(tid) ||
    q.get('reward_amount') !== '3' ||
    q.get('reward_item') !== 'games'
  )
    return null;
  const key = (await load()).get(parts[3]);
  return key &&
    verify(
      'sha256',
      Buffer.from(parts[1]),
      key,
      Buffer.from(parts[2], 'base64url')
    )
    ? { ticket, tid }
    : null;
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
  const [starts, rewards] = await Promise.all([
    new MultiplayerGameRepository(db).begunAt(owner),
    db.query(rewardRows(owner)),
  ]);
  const used = starts.filter((at) => ledgerTimeMs(at) >= day).length;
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
    ON CONFLICT DO NOTHING`);
  return result.changes === 1 ? ticket.owner_id : null;
}

export function createRewardApp() {
  return new Hono<ApiHonoEnv>()
    .get('/rewards/ready', async (c) => {
      const cfg = await configuration();
      const ready = Boolean(
        cfg.web &&
          cfg.android &&
          cfg.ios &&
          cfg.android !== cfg.ios &&
          (await googleKeys()).size
      );
      return c.json({ ready }, ready ? 200 : 503, {
        'Cache-Control': 'no-store',
      });
    })
    .post('/rewards/start', async (c) => {
      const {
        sqlClient: db,
        sessionAuth,
        clock,
        createId,
      } = requireRequestStore();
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
      const ticket = await issueRewardTicket(db, owner, now, {
        id: createId(),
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
    .get('/rewards/callback', async (c) => {
      const cfg = await configuration();
      const event = await verifiedCompletion(
        new URL(c.req.url).search.slice(1),
        [cfg.android, cfg.ios]
      );
      if (!event) return c.body(null, 403);
      await creditReward(event);
      return c.text('OK', 200, { 'Cache-Control': 'no-store' });
    });
}

async function creditReward(event: { ticket: string; tid: string }) {
  const { sqlClient, clock } = requireRequestStore();
  const start = clock.now();
  let outcome: number | false = false;
  try {
    const owner = await recordCompletion(sqlClient, event, start);
    if (owner)
      await notifyUserChannels([owner], 'matched-game-reward', {
        tables: ['permissions_quota_ledger'],
      });
    if (owner !== undefined) outcome = clock.now() - start;
  } finally {
    if (!event.tid.startsWith('web:'))
      createServiceRecorder().record('matched-game-reward', outcome);
  }
}
