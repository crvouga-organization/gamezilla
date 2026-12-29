import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql, { join } from '@platform/sql-shared/sql';
import { notifyChannels } from '@platform/sync-engine-server/notify-channels';
import type { MutationEnv } from '@platform/sync-engine-shared/mutations-types';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import { drainAndNotifyOutbox } from '@product/app-root-server/outbox-drain';
import { MultiplayerGameChanged } from '@product/game-matchmaking-shared/match-room';
import { MultiplayerNoticesDue } from '@product/game-matchmaking-shared/multiplayer-notices';
import {
  OpponentRequested,
  OpponentRetryDue,
} from '@product/game-matchmaking-shared/opponent-requested';
import type { ProductHarness } from '@product/test-world-harness/harness';
import type { PlayerIdentity } from '@product/test-world-harness/identity';
import {
  accountPlayer,
  playerIdentityOf,
  playerMutationEnv,
} from '@product/test-world-harness/identity';

export async function multiplayerFixture(
  s: ProductHarness,
  actor: string,
  run: (tx: SqlTx, env: MutationEnv) => Promise<readonly string[]>
): Promise<void> {
  const owner = await playerIdentityOf(s, actor);
  if (owner === null) throw new Error(`Missing ${actor}'s identity`);
  await multiplayerTransaction(s, owner, run);
}

const A_DAY_MS = 86_400_000;

export async function leaveMatchingToTheScenario(
  tx: SqlTx,
  nowMs: number
): Promise<void> {
  const later = new Date(nowMs + A_DAY_MS).toISOString();
  const asked = sql`SELECT id FROM outbox_events
    WHERE type IN (${OpponentRequested.type}, ${OpponentRetryDue.type})
      AND deleted_at IS NULL`;
  await tx.run(sql`UPDATE outbox_deliveries SET available_at = ${later}
    WHERE processed_at IS NULL AND event_id IN (${asked})`);
  await tx.run(sql`UPDATE outbox_events SET available_at = ${later}
    WHERE id IN (${asked})`);
}

function gamePlayers(
  images: Readonly<Record<string, readonly Record<string, unknown>[]>>
): string[] {
  return (images['chess_multiplayer_games'] ?? []).flatMap((row) =>
    [row['white_id'], row['black_id'], row['red_id'], row['blue_id']].filter(
      (id): id is string => typeof id === 'string' && id.length > 0
    )
  );
}

const DELIVERED_AT_ONCE = [
  MultiplayerGameChanged.type,
  MultiplayerNoticesDue.type,
] as const;

export async function multiplayerTransaction(
  s: ProductHarness,
  owner: string | PlayerIdentity,
  run: (tx: SqlTx, env: MutationEnv) => Promise<readonly string[]>
): Promise<void> {
  const base = playerMutationEnv(
    typeof owner === 'string' ? accountPlayer(owner) : owner,
    s.harness.server
  );
  const env = {
    ...base,
    serverNow: base.now,
    turnGames: s.harness.composition.app.turnGames,
  };
  let tables: readonly string[] = [];
  const owners = await s.harness.serverSql.sqlClient.transaction(async (tx) => {
    const wrapped = wrapMutationDb(tx, env);
    const affected = await run(wrapped.tx, env);
    const capture = wrapped.getCapture();
    tables = capture.tables;
    return [...new Set([...affected, ...gamePlayers(capture.images)])];
  });
  const pubsub = s.harness.server.events;
  if (pubsub === null)
    throw new Error('Multiplayer fixture requires the composed pubsub');
  const matchEvents = await s.harness.serverSql.sqlClient.query(
    sql<{
      id: string;
    }>`SELECT id FROM outbox_events WHERE type IN (${join([...DELIVERED_AT_ONCE])}) AND deleted_at IS NULL`
  );
  if (matchEvents.length > 0)
    await drainAndNotifyOutbox({
      db: s.harness.serverSql.sqlClient,
      clock: s.harness.clock,
      createId: s.session.ports.createId,
      pubsub,
      objectStore: s.harness.server.blob,
      consumerRegistry: s.harness.outboxConsumers(),
      eventIds: matchEvents.map((event) => event.id),
    });
  await notifyChannels({
    pubsub,
    sql: s.harness.serverSql.sqlClient,
    tables,
    topics: owners.map((id) => `user:${id}`),
    label: 'multiplayer-fixture',
    now: s.harness.clock.now,
  });
}
