import { assert } from '@platform/assert-shared/singleton';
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
import type { ChessHistoryCodecPort } from '@product/match-history-shared/match-history-codec';
import type { MatchHistorySeatKindCode } from '@product/match-history-shared/match-history-extras';
import {
  MATCH_HISTORY_META,
  META_CODES,
} from '@product/match-history-shared/match-history-meta';
import {
  buildFriendMatchHistoryRow,
  insertMatchHistoryRows,
  loadRegisteredChessHistoryCodec,
  type MatchHistoryRowWrite,
} from '@product/match-history-shared/match-history-writer';
import * as z from 'zod';
import {
  asHistoryOutcome,
  tryInsertSingleCompact,
} from './finished-sessions-compact';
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
        gameSessionSeatedPeople(game).length > 1 &&
        !(game.outcome === 'aborted' && game.moves.length < game.sides.length)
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
type SessionRow = ReturnType<typeof sessionRow> & {
  readonly game: GameSession;
};

function sessionRowWithGame(
  spaceId: string,
  game: GameSession,
  rules: GamePositionRules,
  endedAt: number
): SessionRow {
  return { ...sessionRow(spaceId, game, rules, endedAt), game };
}

function assertRetry(
  existing: Omit<SessionRow, 'game'>,
  incoming: Omit<SessionRow, 'game'>
) {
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
    const row = sessionRowWithGame(spaceId, game, rules, game.endedAt);
    const previous = rows.get(row.id);
    if (previous) {
      const { game: _prev, ...stored } = previous;
      const { game: _next, ...incoming } = row;
      assertRetry(stored, incoming);
    }
    rows.set(row.id, row);
  }
  return rows;
}

const SEAT_KIND_TO_CODE: Readonly<
  Record<GameSession['white']['kind'], MatchHistorySeatKindCode>
> = {
  person: 'p',
  bot: 'b',
  local: 'l',
  open: 'o',
  closed: 'c',
  invitation: 'i',
};

function friendWriteFor(
  row: SessionRow,
  chessCodec: ChessHistoryCodecPort | undefined
): MatchHistoryRowWrite | null {
  const { game } = row;
  const startedMs = game.startedAt ?? Date.parse(row.ended_at);
  const endedMs = Date.parse(row.ended_at);
  const timeControl =
    game.minutes > 0
      ? `${String(game.minutes)}+${String(game.increment)}`
      : null;
  const remainingClocksMs =
    game.minutes > 0
      ? game.moves.map((_, index) =>
          index % 2 === 0 ? game.remaining.white : game.remaining.black
        )
      : undefined;
  return buildFriendMatchHistoryRow(
    {
      id: row.id,
      spaceId: row.space_id,
      gameId: row.game_id,
      whiteId: row.white_id,
      blackId: row.black_id,
      redId: row.red_id,
      blueId: row.blue_id,
      outcome: asHistoryOutcome(row.outcome),
      winners: row.winners,
      reason: game.outcomeReason,
      timeControl,
      finalFen: game.fen,
      moves: game.moves.map((move) => move.uci),
      ...(remainingClocksMs === undefined ? {} : { remainingClocksMs }),
      hadStandIn: game.hadStandIn === true || game.standIns.length > 0,
      rewound: game.rewound === true,
      endedAtIso: row.ended_at,
      extras: {
        san: game.moves.map((move) => move.san),
        sk: (['white', 'black', 'red', 'blue'] as const).map(
          (side) => SEAT_KIND_TO_CODE[game[side].kind]
        ),
        or: game.outcomeReason,
        to: game.outcome,
        mn: game.minutes,
        inc: game.increment,
        df: [
          game.difficulty.white,
          game.difficulty.black,
          game.difficulty.red,
          game.difficulty.blue,
        ],
        st: Math.max(0, endedMs - startedMs),
        gm: game.mode,
      },
    },
    chessCodec
  );
}

type StoredCompactRow = {
  readonly id: string;
  readonly space_id: string | null;
  readonly white_id: string | null;
  readonly black_id: string | null;
  readonly red_id: string | null;
  readonly blue_id: string | null;
  readonly meta: unknown;
  readonly payload: string;
  readonly deleted_at: string | null;
};

function compactSeat(
  incoming: MatchHistoryRowWrite,
  seatNumber: number
): string | null {
  return (
    incoming.extraSeats.find((seat) => seat.seat === seatNumber)?.ownerId ??
    null
  );
}

function sameCompactRow(
  stored: StoredCompactRow,
  incoming: MatchHistoryRowWrite
): boolean {
  return (
    stored.space_id === (incoming.spaceId ?? null) &&
    stored.white_id === incoming.whiteId &&
    stored.black_id === incoming.blackId &&
    stored.red_id === compactSeat(incoming, 2) &&
    stored.blue_id === compactSeat(incoming, 3) &&
    Number(stored.meta) === incoming.meta &&
    stored.payload === incoming.payload
  );
}

function assertCompactRetry(
  stored: StoredCompactRow,
  incoming: MatchHistoryRowWrite
): void {
  if (!sameCompactRow(stored, incoming)) {
    throw new Error('Conflicting finished game session');
  }
}

function reconcileLegacyBatch(
  foundLegacy: readonly (Omit<SessionRow, 'game'> & {
    deleted_at: string | null;
  })[],
  rows: ReadonlyMap<string, SessionRow>,
  missing: Map<string, SessionRow>
): void {
  for (const { deleted_at, ...stored } of foundLegacy) {
    const candidate = rows.get(stored.id);
    if (!candidate) continue;
    if (!deleted_at && !erased(stored)) {
      const { game: _game, ...incoming } = candidate;
      assertRetry(stored, incoming);
    }
    missing.delete(stored.id);
  }
}

function reconcileCompactBatch(
  foundCompact: readonly StoredCompactRow[],
  rows: ReadonlyMap<string, SessionRow>,
  missing: Map<string, SessionRow>,
  chessCodec: ChessHistoryCodecPort | undefined
): void {
  for (const stored of foundCompact) {
    const candidate = rows.get(stored.id);
    if (!candidate) continue;
    if (!stored.deleted_at && !MATCH_HISTORY_META.hasErasedSeat(stored.meta)) {
      const write = friendWriteFor(candidate, chessCodec);
      if (write !== null) assertCompactRetry(stored, write);
    }
    missing.delete(stored.id);
  }
}

type LegacyRow = Omit<SessionRow, 'game'> & { deleted_at: string | null };
type CombinedStoredRow = LegacyRow & {
  readonly row_kind: 'legacy' | 'compact';
  readonly meta: unknown;
  readonly payload: string | null;
};

async function missingSessions(
  tx: KeepingCtx['tx'],
  rows: ReadonlyMap<string, SessionRow>,
  chessCodec: ChessHistoryCodecPort | undefined
) {
  const missing = new Map(rows);
  const ids = [...rows.keys()];
  const count = Math.ceil(ids.length / KEPT_SESSIONS_AT_ONCE);
  assert.nonNegativeInteger(count, 'session batch count must be non-negative');
  const batches = Array.from({ length: count }, (_, idx) =>
    ids.slice(idx * KEPT_SESSIONS_AT_ONCE, (idx + 1) * KEPT_SESSIONS_AT_ONCE)
  );
  for (const batch of batches) {
    const idSql = batch.map((id) => sql`${id}`);
    const found = await tx.query(sql<CombinedStoredRow>`
      SELECT 'legacy' AS row_kind, id, space_id, game_id, white_id, black_id, red_id, blue_id, outcome, winners, started_at, ended_at, record, CAST(NULL AS BIGINT) AS meta, CAST(NULL AS TEXT) AS payload, deleted_at
        FROM game_finished_sessions WHERE id IN (${join(idSql)})
      UNION ALL
      SELECT 'compact' AS row_kind, mh.id, sp.space_id, '' AS game_id, mh.white_id, mh.black_id, es_r.owner_id AS red_id, es_b.owner_id AS blue_id, '' AS outcome, CAST(NULL AS TEXT) AS winners, CASE WHEN 1 = 0 THEN mh.created_at ELSE NULL END AS started_at, CASE WHEN 1 = 0 THEN mh.created_at ELSE NULL END AS ended_at, CAST(NULL AS TEXT) AS record, mh.meta, mh.payload, mh.deleted_at
        FROM match_history AS mh
        LEFT JOIN match_history_spaces AS sp ON sp.match_id = mh.id
        LEFT JOIN match_history_extra_seats AS es_r ON es_r.match_id = mh.id AND es_r.seat = 2
        LEFT JOIN match_history_extra_seats AS es_b ON es_b.match_id = mh.id AND es_b.seat = 3
        WHERE mh.id IN (${join(idSql)})`);
    reconcileLegacyBatch(
      found
        .filter((row) => row.row_kind === 'legacy')
        .map(({ row_kind: _k, meta: _m, payload: _p, ...legacy }) => ({
          ...legacy,
          outcome: asHistoryOutcome(legacy.outcome),
        })),
      rows,
      missing
    );
    reconcileCompactBatch(
      found
        .filter((row) => row.row_kind === 'compact')
        .map((row) => ({ ...row, payload: row.payload ?? '' })),
      rows,
      missing,
      chessCodec
    );
  }
  return [...missing.values()];
}

function erased(row: Omit<SessionRow, 'game'>) {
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

async function insertLegacySessions(
  tx: KeepingCtx['tx'],
  spaceId: string,
  legacy: readonly SessionRow[],
  iso: string
): Promise<number> {
  if (legacy.length === 0) return 0;
  const result =
    await tx.run(sql`INSERT INTO game_finished_sessions (id, space_id, game_id, white_id, black_id, red_id, blue_id, outcome, winners, started_at, ended_at, record, created_at, updated_at, deleted_at)
    VALUES ${bulk(
      legacy.map((row) => [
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
  return result.changes;
}

async function tryKeepSingleSession(
  tx: KeepingCtx['tx'],
  allRows: ReadonlyMap<string, SessionRow>,
  chessCodec: ChessHistoryCodecPort | undefined,
  iso: string
): Promise<boolean> {
  if (allRows.size !== 1) return false;
  const [only] = allRows.values();
  if (only === undefined || META_CODES.gameKind(only.game_id) === 0)
    return false;
  const write = friendWriteFor(only, chessCodec);
  return write !== null && (await tryInsertSingleCompact(tx, write, iso));
}

export async function keepFinishedSessions(
  ctx: KeepingCtx,
  spaceId: string,
  games: GameSessions
): Promise<{ readonly all: boolean }> {
  const finished = sessionsWorthKeeping(games);
  if (finished.length === 0) return { all: true };
  const allRows = sessionRows(ctx.env, spaceId, finished);
  const needsChess = [...allRows.values()].some(
    (row) => row.game_id === 'chess'
  );
  const chessCodec = needsChess
    ? await loadRegisteredChessHistoryCodec()
    : undefined;
  const iso = ctx.env.now().toISOString();
  if (await tryKeepSingleSession(ctx.tx, allRows, chessCodec, iso))
    return { all: true };
  const unkept = await missingSessions(ctx.tx, allRows, chessCodec);
  const missing = unkept.slice(0, KEPT_SESSIONS_AT_ONCE);
  const all = missing.length === unkept.length;
  if (missing.length === 0) return { all };
  const compact: MatchHistoryRowWrite[] = [];
  const legacy: SessionRow[] = [];
  for (const row of missing) {
    const write =
      META_CODES.gameKind(row.game_id) !== 0
        ? friendWriteFor(row, chessCodec)
        : null;
    if (write !== null) compact.push(write);
    else legacy.push(row);
  }
  const [compactInserted, legacyInserted] = await Promise.all([
    insertMatchHistoryRows(ctx.tx, compact, iso),
    insertLegacySessions(ctx.tx, spaceId, legacy, iso),
  ]);
  if (compactInserted + legacyInserted === missing.length) return { all };
  const pending = await missingSessions(
    ctx.tx,
    new Map(missing.map((row) => [row.id, row])),
    chessCodec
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
