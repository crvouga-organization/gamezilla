import { createHash, timingSafeEqual } from 'node:crypto';
import { requireRequestStore } from '@libs/app-root-shared-ts/request-scope';
import { rewardSellers } from '@libs/app-root-shared-ts/reward-sellers';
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
type Config = { key: string; game: string; secret: string; player: string };

async function configuration(forCallback = false): Promise<Config | null> {
  const { secretStore } = requireRequestStore();
  const values = await secretStore.getOptionalMany([
    'APPLIXIR_ADS_TXT',
    'APPLIXIR_API_KEY',
    'APPLIXIR_GAME_ID',
    'APPLIXIR_CALLBACK_SECRET',
    'REWARD_PLAYER_URL',
  ]);
  const get = (name: string) => values[name]?.readSecretValue().trim() ?? '';
  const key = get('APPLIXIR_API_KEY');
  const game = get('APPLIXIR_GAME_ID');
  const secret = get('APPLIXIR_CALLBACK_SECRET');
  const player = get('REWARD_PLAYER_URL');
  if (!key || !game || secret.length < 32) return null;
  // Stopping new offers must not discard completions already in flight.
  if (forCallback) return { key, game, secret, player };
  const url = URL.canParse(player) ? new URL(player) : null;
  if (
    !rewardSellers(get('APPLIXIR_ADS_TXT')).length ||
    url?.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    return null;
  return { key, game, secret, player };
}

// The provider signs userId and tid, but not customData. Only a server-issued
// ticket travels to the player. The account and grant size stay here.
export function verifiedCompletion(query: URLSearchParams, config: Config) {
  const ticket = query.get('userId') ?? '';
  const tid = query.get('tid') ?? '';
  const signature = query.get('signature') ?? '';
  if (
    query.get('gameApiKey') !== config.key ||
    query.get('gameId') !== config.game ||
    !/^[a-f0-9-]{36}$/i.test(ticket) ||
    !/^[a-z0-9_-]{1,128}$/i.test(tid) ||
    !/^[a-f0-9]{32}$/.test(signature)
  )
    return null;
  const expected = createHash('md5')
    .update(config.key + config.game + ticket + tid + config.secret)
    .digest('hex');
  const encode = new TextEncoder();
  return timingSafeEqual(encode.encode(signature), encode.encode(expected))
    ? { ticket, tid }
    : null;
}

export async function issueRewardTicket(
  db: SqlTx,
  owner: string,
  now: number,
  id: string
) {
  const day = Math.floor(now / DAY) * DAY;
  const [starts, rewards] = await Promise.all([
    new MultiplayerGameRepository(db).begunAt(owner),
    db.query(rewardRows(owner)),
  ]);
  const used = starts.filter((at) => ledgerTimeMs(at) >= day).length;
  const earned = unitsSince(rewards, day);
  if (used < FREE_MATCHED_GAMES_PER_DAY + earned) return null;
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
  // Primary key deduplicates deliveries globally. Owner/key also fences
  // simultaneous completions from two devices using the same ticket.
  const result = await db.run(sql`INSERT INTO permissions_quota_ledger
    (id, owner_id, quota, amount, idempotency_key, consumed_at, policy_version, created_at, updated_at)
    SELECT ${'applixir:' + event.tid}, owner_id, ${MATCH_REWARD}, ${MATCHED_GAMES_PER_REWARD},
      ${'ad-grant:' + event.ticket}, ${at},${PERMISSION_POLICY_VERSION},${at},${at}
    FROM permissions_quota_ledger WHERE id = ${event.ticket} AND quota = ${TICKET} AND deleted_at IS NULL
    ON CONFLICT DO NOTHING`);
  return result.changes === 1 ? ticket.owner_id : null;
}

export function createRewardApp() {
  return new Hono<ApiHonoEnv>()
    .get('/rewards/ready', async (c) => {
      const cfg = await configuration();
      return c.json({ ready: cfg !== null }, cfg ? 200 : 503, {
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
      if (!cfg) return c.body(null, 503);
      const ticket = await issueRewardTicket(db, owner, now, createId());
      if (!ticket) return c.body(null, 409);
      const url = new URL(cfg.player);
      url.hash = new URLSearchParams({ ticket, key: cfg.key }).toString();
      return c.json({ url: url.href }, 200, { 'Cache-Control': 'no-store' });
    })
    .get('/rewards/callback', async (c) => {
      const cfg = await configuration(true);
      const event =
        cfg && verifiedCompletion(new URL(c.req.url).searchParams, cfg);
      if (!event) return c.body(null, 403);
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
        createServiceRecorder().record('matched-game-reward', outcome);
      }
      return c.text('OK', 200, { 'Cache-Control': 'no-store' });
    });
}
