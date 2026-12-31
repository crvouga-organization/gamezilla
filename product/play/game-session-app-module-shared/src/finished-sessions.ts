import sql, { bulk } from '@platform/sql-shared/sql';
import type { MutationCtx } from '@platform/sync-engine-shared/mutations-types';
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
import { seatedIn } from './finished-sessions-query';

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

export async function keepFinishedSessions(
  ctx: KeepingCtx,
  spaceId: string,
  games: GameSessions
): Promise<{ readonly all: boolean }> {
  const finished = sessionsWorthKeeping(games);
  if (finished.length === 0) return { all: true };
  const rows = await ctx.tx.query(
    sql<{
      readonly id: string;
    }>`SELECT id FROM game_finished_sessions WHERE space_id = ${spaceId}`
  );
  const kept = new Set(rows.map((row) => row.id));
  const { games: known } = requireTurnGames(ctx.env);
  const iso = ctx.env.now().toISOString();
  const unkept = finished.flatMap((game) => {
    const id = keptSessionId(spaceId, game);
    const rules = known.find((each) => each.rules.recognizes(game.fen));
    if (kept.has(id) || rules === undefined || game.endedAt === null) return [];
    return [
      {
        ...sessionResult(game, rules.rules),
        id,
        gameId: rules.rules.id,
        startedAt: new Date(game.startedAt ?? game.endedAt).toISOString(),
        endedAt: new Date(game.endedAt).toISOString(),
        record: JSON.stringify(game),
      },
    ];
  });
  const missing = unkept.slice(0, KEPT_SESSIONS_AT_ONCE);
  const all = missing.length === unkept.length;
  if (missing.length === 0) return { all };
  await ctx.tx.run(sql`INSERT INTO game_finished_sessions (id, space_id, game_id, white_id, black_id, red_id, blue_id, outcome, winners, started_at, ended_at, record, created_at, updated_at, deleted_at)
    VALUES ${bulk(
      missing.map((row) => [
        row.id,
        spaceId,
        row.gameId,
        row.white_id,
        row.black_id,
        row.red_id,
        row.blue_id,
        row.outcome,
        row.winners,
        row.startedAt,
        row.endedAt,
        row.record,
        iso,
        iso,
        null,
      ])
    )} ON CONFLICT (id) DO NOTHING`);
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
    const parsed: unknown = JSON.parse(raw);
    return (
      typeof parsed === 'object' &&
      parsed !== null &&
      !Array.isArray(parsed) &&
      (parsed as Record<string, unknown>)['v'] === 1 &&
      Array.isArray((parsed as Record<string, unknown>)['m'])
    );
  } catch {
    return false;
  }
}

export async function eraseFinishedSessions(ctx: MutationCtx): Promise<void> {
  const person = ctx.env.actorId;
  await ctx.tx.run(sql`UPDATE game_finished_sessions
    SET white_id = CASE WHEN white_id = ${person} THEN 'deleted:' || id || ':white' ELSE white_id END,
      black_id = CASE WHEN black_id = ${person} THEN 'deleted:' || id || ':black' ELSE black_id END,
      red_id = CASE WHEN red_id = ${person} THEN 'deleted:' || id || ':red' ELSE red_id END,
      blue_id = CASE WHEN blue_id = ${person} THEN 'deleted:' || id || ':blue' ELSE blue_id END,
      record = REPLACE(record, ${JSON.stringify(person)}, ${'"deleted"'})
    WHERE ${seatedIn(person)}`);
}
