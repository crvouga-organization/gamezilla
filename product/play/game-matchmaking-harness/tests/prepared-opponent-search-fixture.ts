import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { matchmakingSchema } from '@platform/matchmaking-sql-shared/tables';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import { attachRequestReadScope } from '@platform/sql-client-shared/statement-cache';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import type {
  MutationEnv,
  ReplicatedMutationInput,
} from '@platform/sync-engine-shared/mutations-types';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import {
  createTurnGames,
  type GameRules,
} from '@platform/turn-game-shared/game-rules';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { opponentSearchId } from '@product/game-matchmaking-search-shared/search-config';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { OpponentRequested } from '@product/game-matchmaking-shared/opponent-requested';
import { CASE_NOW_MS } from '@product/permissions-shared/people';
import {
  mutationEnvFor,
  uniqueTables,
} from '@product/permissions-shared/world';
import { PROFILE_TABLES } from '@product/profile-shared/tables';
import { SPACES_TABLES } from '@product/spaces-shared/tables';

const rules: GameRules = {
  id: 'counter',
  recognizes: (position) => position.startsWith('counter:'),
  initial: () => 'counter:0',
  play: () => null,
  legal: () => [],
  replay: () => 'counter:0',
  canWin: () => true,
  moves: () => [],
};
const turnGames = createTurnGames([
  {
    rules,
    capabilities: {
      matchmaking: {
        clockChoices: true,
        namespace: 'counter/',
        notice: { side: String, ending: String, timeoutDraw: String },
      },
      history: { record: () => '' },
    },
  },
]);
export const control = { clientId: 'phone', token: 'private-phone-proof' };
export const request = {
  requestId: `${CASE_NOW_MS}:original`,
  timeControl: 'counter/5+0',
  stakes: 'rated',
  spaceControl: control,
} as const;
export const prepare = { ...request, phase: 'prepare' } as const;
export const activate = { ...request, phase: 'activate' } as const;
export const unavailable = { code: 'CHESS_UNAVAILABLE' };

function readSearchState(db: SqlClientImplBunSqlite) {
  const waiting = () =>
    db.query(sql<{ id: string }>`
    SELECT id FROM matchmaking_waiting WHERE deleted_at IS NULL`);
  const projected = () =>
    db.query(sql<{
      search_id: string;
      time_control: string;
      stakes: string;
      lease_until_ms: number;
    }>`
    SELECT search_id, time_control, stakes, lease_until_ms FROM chess_opponent_searches
    WHERE standing = 'waiting' AND deleted_at IS NULL`);
  const requested = () =>
    db.query(sql<{ id: string }>`
    SELECT id FROM outbox_events WHERE type = ${OpponentRequested.type}`);
  return { waiting, projected, requested };
}

export async function openSearch() {
  const db = SqlClientImplBunSqlite.openMemory();
  await db.connect();
  await reconcileSqliteSchema(
    db,
    registerTables(
      uniqueTables([
        ...MULTIPLAYER_TABLES,
        ...PROFILE_TABLES,
        ...BILLING_TABLES,
        ...SPACES_TABLES,
      ])
    )
  );
  await reconcileSqliteSchema(db, matchmakingSchema);
  await reconcileOutbox(db);
  let elapsed = 0;
  const identity = mutationEnvFor(
    'account without a subscription',
    CASE_NOW_MS
  );
  const env = {
    ...identity,
    turnGames,
    serverNow: () => new Date(CASE_NOW_MS + elapsed),
  };
  const ticket = (id: string) => opponentSearchId(env.actorId, id);
  const run = <A>(
    mutation: ReplicatedMutationInput<A>,
    args: A,
    actor: MutationEnv = env
  ) =>
    db.transaction(async (raw) => {
      const { tx, getCapture } = wrapMutationDb(
        attachRequestReadScope(raw),
        actor
      );
      await mutation.run({ tx, env: actor }, args);
      return getCapture().tables;
    });
  const stop = {
    requestId: 'stop',
    searchId: ticket(request.requestId),
    pendingFind: request.requestId,
    spaceControl: control,
  };
  return {
    db,
    env,
    ticket,
    stop,
    run,
    ...readSearchState(db),
    at: (ms: number) => {
      elapsed = ms;
    },
    [Symbol.asyncDispose]: () => db.disconnect(),
  };
}
