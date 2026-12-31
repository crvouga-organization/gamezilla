import { plainDeepEqual } from '@platform/room-shared/plain-deep-equal';
import sql, { bulk, join } from '@platform/sql-shared/sql';
import type { MutationCtx } from '@platform/sync-engine-shared/mutations-types';
import { findPositionRules } from '@platform/turn-game-shared/game-capabilities';
import {
  type GamePositionRules,
  type GameSide,
  requireTurnGames,
} from '@platform/turn-game-shared/game-rules';
import { matchedResult } from '@product/game-matchmaking-shared/match-winners';
import {
  gameSessionEndedEarly,
  gameSessionWinners,
} from '@product/game-session-shared/game-session-outcome';
import {
  type GameSession,
  type GameSessions,
  gameSessionSchema,
  gameSessionSeatedPeople,
} from '@product/game-session-shared/game-session-state';
import * as z from 'zod';
import { seatedIn } from './finished-sessions-query';

const compactSessionRecordSchema = z.object({
  v: z.literal(1),
  m: z.array(z.unknown()),
});

export const KEPT_SESSIONS_AT_ONCE = 20;
const UNSCORED = { outcome: 'unscored', winners: null } as const;

export function keptSessionId(spaceId: string, game: GameSession): string {
  return `${spaceId}:${game.id}`;
}

export function sessionsWorthKeeping({ current, history }: GameSessions) {
  const sessions = current === null ? history : [...history, current];
  return sessions
    .filter(
      (game) =>
        game.status === 'completed' &&
        game.endedAt !== null &&
        gameSessionSeatedPeople(game).length > 1
    )
    .reverse();
}

function scoreOf(game: GameSession, rules: GamePositionRules) {
  const winners = gameSessionWinners(game);
  const scored =
    winners.length > 0 &&
    game.hadStandIn === false &&
    game.standIns.length === 0 &&
    !gameSessionEndedEarly(game) &&
    rules.cooperative?.(game.fen) !== true;
  return scored ? matchedResult(winners, game.sides) : UNSCORED;
}

function seatOf(game: GameSession, side: GameSide): string | null {
  return game[side].kind === 'person' ? game[side].person : null;
}

export function sessionResult(game: GameSession, rules: GamePositionRules) {
  const { outcome, winners } = scoreOf(game, rules);
  return {
    white_id: seatOf(game, 'white'),
    black_id: seatOf(game, 'black'),
    red_id: seatOf(game, 'red'),
    blue_id: seatOf(game, 'blue'),
    outcome,
    winners: winners ?? null,
  };
}

type KeepingCtx = {
  readonly tx: MutationCtx['tx'];
  readonly env: Pick<MutationCtx['env'], 'now' | 'turnGames'>;
};

function sessionRow(
  spaceId: string,
  game: GameSession,
  rules: GamePositionRules,
  endedAt: number
) {
  return {
    ...sessionResult(game, rules),
    id: keptSessionId(spaceId, game),
    space_id: spaceId,
    game_id: rules.id,
    started_at: new Date(game.startedAt ?? endedAt).toISOString(),
    ended_at: new Date(endedAt).toISOString(),
    record: JSON.stringify(game),
  };
}
type SessionRow = ReturnType<typeof sessionRow>;

function assertRetry(existing: SessionRow, incoming: SessionRow) {
  const previous = keptSessionOf(existing);
  if (
    existing.space_id !== incoming.space_id ||
    existing.game_id !== incoming.game_id ||
    !previous ||
    !plainDeepEqual(previous, keptSessionOf(incoming)) ||
    !plainDeepEqual(
      { ...existing, record: null },
      { ...incoming, record: null }
    )
  )
    throw new Error('Conflicting finished game session');
}

function sessionRows(
  env: KeepingCtx['env'],
  spaceId: string,
  finished: readonly GameSession[]
) {
  const rows = new Map<string, SessionRow>();
  const catalogue = requireTurnGames(env);
  for (const game of finished) {
    const rules = findPositionRules(catalogue, game.fen);
    if (!rules || game.endedAt === null) continue;
    const row = sessionRow(spaceId, game, rules, game.endedAt);
    const previous = rows.get(row.id);
    if (previous) assertRetry(previous, row);
    rows.set(row.id, row);
  }
  return rows;
}

async function missingSessions(
  tx: KeepingCtx['tx'],
  rows: ReadonlyMap<string, SessionRow>
) {
  const missing = new Map(rows);
  const ids = [...rows.keys()];
  for (let index = 0; index < ids.length; index += KEPT_SESSIONS_AT_ONCE) {
    const batch = ids.slice(index, index + KEPT_SESSIONS_AT_ONCE);
    const found = await tx.query(
      sql<
        SessionRow & { deleted_at: string | null }
      >`SELECT id,space_id,game_id,white_id,black_id,red_id,blue_id,outcome,winners,started_at,ended_at,record,deleted_at FROM game_finished_sessions WHERE id IN (${join(batch)})`
    );
    for (const { deleted_at, ...stored } of found) {
      const candidate = rows.get(stored.id);
      if (!candidate) continue;
      if (!deleted_at && !erased(stored)) assertRetry(stored, candidate);
      missing.delete(stored.id);
    }
  }
  return [...missing.values()];
}

function erased(row: SessionRow) {
  if (
    [row.white_id, row.black_id, row.red_id, row.blue_id].some((id) =>
      id?.startsWith('deleted:')
    )
  )
    return true;
  const game = keptSessionOf(row);
  if (!game) return false;
  return [
    game.creator,
    game.drawOfferedBy,
    ...game.drawAcceptedBy,
    ...game.declinedOffers,
    ...(game.undoApprovals ?? []),
    ...(game.tournamentSeats ?? []),
  ].includes('deleted');
}

export async function keepFinishedSessions(
  ctx: KeepingCtx,
  spaceId: string,
  games: GameSessions
): Promise<{ readonly all: boolean }> {
  const finished = sessionsWorthKeeping(games);
  if (finished.length === 0) return { all: true };
  const unkept = await missingSessions(
    ctx.tx,
    sessionRows(ctx.env, spaceId, finished)
  );
  const iso = ctx.env.now().toISOString();
  const missing = unkept.slice(0, KEPT_SESSIONS_AT_ONCE);
  const all = missing.length === unkept.length;
  if (missing.length === 0) return { all };
  await ctx.tx.run(sql`INSERT INTO game_finished_sessions (id, space_id, game_id, white_id, black_id, red_id, blue_id, outcome, winners, started_at, ended_at, record, created_at, updated_at, deleted_at)
    VALUES ${bulk(
      missing.map((row) => [
        row.id,
        spaceId,
        row.game_id,
        row.white_id,
        row.black_id,
        row.red_id,
        row.blue_id,
        row.outcome,
        row.winners,
        row.started_at,
        row.ended_at,
        row.record,
        iso,
        iso,
        null,
      ])
    )} ON CONFLICT (id) DO NOTHING`);
  const pending = await missingSessions(
    ctx.tx,
    new Map(missing.map((row) => [row.id, row]))
  );
  if (pending.length) throw new Error('Failed to keep finished game session');
  return { all };
}

export function keptSessionOf(row: {
  readonly record?: unknown;
}): GameSession | null {
  if (typeof row.record !== 'string') return null;
  try {
    const parsed = gameSessionSchema.safeParse(JSON.parse(row.record));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function isCompactSessionRecord(raw: unknown): boolean {
  if (typeof raw !== 'string') return false;
  try {
    return compactSessionRecordSchema.safeParse(JSON.parse(raw)).success;
  } catch {
    return false;
  }
}

const PEOPLE_LISTS = new Set([
  'tournamentSeats',
  'drawAcceptedBy',
  'undoApprovals',
  'declinedOffers',
]);
const PEOPLE_FIELDS = new Set(['creator', 'person', 'drawOfferedBy']);
function redactSession(record: string | null, person: string) {
  if (record === null) return null;
  try {
    const value: unknown = JSON.parse(record, (key, entry: unknown) => {
      if (PEOPLE_LISTS.has(key) && Array.isArray(entry))
        return entry.map((id: unknown) => (id === person ? 'deleted' : id));
      return PEOPLE_FIELDS.has(key) && entry === person ? 'deleted' : entry;
    });
    return JSON.stringify(value);
  } catch {
    return record.replaceAll(JSON.stringify(person), '"deleted"');
  }
}

export async function eraseFinishedSessions(ctx: MutationCtx): Promise<void> {
  const person = ctx.env.actorId;
  const iso = (ctx.env.serverNow ?? ctx.env.now)().toISOString();
  const rows = await ctx.tx.query(
    sql<{
      id: string;
      record: string | null;
      seated: number;
    }>`SELECT id, record, CASE WHEN ${seatedIn(person)} THEN 1 ELSE 0 END AS seated FROM game_finished_sessions WHERE ${seatedIn(person)} OR REPLACE(record, ${JSON.stringify(person)}, ${'"deleted"'}) <> record`
  );
  for (const row of rows) {
    const redacted = redactSession(row.record, person);
    if (!row.seated && redacted === row.record) continue;
    const result = await ctx.tx.run(sql`UPDATE game_finished_sessions
    SET white_id = CASE WHEN white_id = ${person} THEN 'deleted:' || id || ':white' ELSE white_id END,
      black_id = CASE WHEN black_id = ${person} THEN 'deleted:' || id || ':black' ELSE black_id END,
      red_id = CASE WHEN red_id = ${person} THEN 'deleted:' || id || ':red' ELSE red_id END,
      blue_id = CASE WHEN blue_id = ${person} THEN 'deleted:' || id || ':blue' ELSE blue_id END,
      record = ${redacted}, updated_at=${iso}
    WHERE id=${row.id} AND COALESCE(record,'')=${row.record ?? ''}`);
    if (result.changes !== 1)
      throw new Error('Finished session changed during erasure');
  }
}
