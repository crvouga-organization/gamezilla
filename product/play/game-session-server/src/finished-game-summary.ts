import { rankEntries } from '@platform/sync-engine-results-shared/result-ranking';
import {
  wireCount,
  wireInstant,
} from '@platform/sync-engine-results-shared/result-values';
import type { QueryCtx } from '@platform/sync-engine-shared/queries-types';
import { readSharedUserMultiplayerGames } from '@product/match-projection-shared/multiplayer-session-query';
import {
  type HeadToHeadGame,
  type MatchActivityEntry,
  type MatchBoard,
  type MatchGameBoard,
  PROFILE_ACTIVITY_LIMIT,
  PROFILE_BOARD_LIMITS,
} from '@product/game-matchmaking-shared/profile-match-queries';
import {
  type FinishedMatch,
  finishedMatchOf,
  matchResultFor,
  withGameBetween,
} from '@product/game-matchmaking-shared/profile-match-standings';
import {
  type ClockSpeed,
  MULTIPLAYER_SPEEDS,
} from '@product/game-matchmaking-shared/time-control';
import { hiddenPlayersSql } from './finished-game-sql';

export type Row = Record<string, unknown>;
export type ResultKind = MatchActivityEntry['result'];
export type RecordCounts = {
  readonly finished: number;
  readonly won: number;
  readonly drawn: number;
};
export type RecentItem = {
  readonly id: string;
  readonly gameId: string | null;
  readonly timeControl: string | null;
  readonly fen: string;
  readonly result: ResultKind;
  readonly startedAt: string;
};
export type FinishedSummary =
  | { readonly kind: 'raw'; readonly rows: readonly Row[] }
  | {
      readonly kind: 'sql';
      readonly counts: RecordCounts;
      readonly recent: readonly RecentItem[];
      readonly overall: MatchBoard;
      readonly gameRows: readonly Row[];
      readonly speedRows: readonly Row[];
    };
export type KeptSummary =
  | { readonly kind: 'raw'; readonly rows: readonly Row[] }
  | {
      readonly kind: 'sql';
      readonly counts: RecordCounts;
      readonly recent: readonly RecentItem[];
    };
export type GameOf = (
  match: Pick<FinishedMatch, 'time_control' | 'fen'>
) => string | null;
export type GamesOf = (matches: readonly FinishedMatch[]) => Promise<GameOf>;

const EMPTY_COUNTS: RecordCounts = { finished: 0, won: 0, drawn: 0 };
const EMPTY_BOARD: MatchBoard = { entries: [], total: 0 };
const NOTHING_PLAYED = { played: 0, won: 0, lost: 0, drawn: 0 } as const;
const FINISHED_OUTCOMES = new Set<unknown>([
  'white',
  'black',
  'red',
  'blue',
  'draw',
]);

function isResultKind(value: unknown): value is ResultKind {
  return value === 'won' || value === 'lost' || value === 'draw';
}

function isAggregatedRows(rows: readonly Row[]): boolean {
  return rows.length === 0 || 'k' in (rows[0] ?? {});
}

function stringOrEmpty(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function standingFromRow(row: Row) {
  return {
    person: String(row['p'] ?? ''),
    wins: wireCount(Number(row['w'] ?? 0)),
    games: wireCount(Number(row['n'] ?? 0)),
    rank: Math.max(1, Number(row['d'] ?? 1)),
  };
}

export function boardFromRankedRows(
  rows: readonly Row[],
  owner: string
): MatchBoard {
  if (rows.length === 0) return EMPTY_BOARD;
  const sorted = [...rows].sort((a, b) => {
    const wa = Number(a['w'] ?? 0);
    const wb = Number(b['w'] ?? 0);
    if (wa !== wb) return wb - wa;
    const pa = String(a['p'] ?? '');
    const pb = String(b['p'] ?? '');
    return pa < pb ? -1 : pa > pb ? 1 : 0;
  });
  const entries = sorted
    .slice(0, PROFILE_BOARD_LIMITS.players)
    .map(standingFromRow);
  const total = wireCount(Number(sorted[0]?.['t'] ?? sorted.length));
  const outsideRow = sorted
    .slice(PROFILE_BOARD_LIMITS.players)
    .find((row) => String(row['p'] ?? '') === owner);
  return {
    entries,
    ...(outsideRow ? { outsideLeaders: standingFromRow(outsideRow) } : {}),
    total,
  };
}

function countsFromSummaryRow(row: Row): RecordCounts {
  return {
    finished: Number(row['n'] ?? 0),
    won: Number(row['w'] ?? 0),
    drawn: Number(row['d'] ?? 0),
  };
}

function recentItemFromFinishedRow(row: Row): RecentItem | null {
  const res = row['res'];
  if (!isResultKind(res)) return null;
  const tc = row['tc'];
  return {
    id: String(row['id'] ?? ''),
    gameId: null,
    timeControl: typeof tc === 'string' && tc.length > 0 ? tc : null,
    fen: stringOrEmpty(row['f']),
    result: res,
    startedAt: wireInstant(row['ts']),
  };
}

function recentItemFromKeptRow(row: Row): RecentItem | null {
  const res = row['res'];
  if (!isResultKind(res)) return null;
  const space = row['sp'];
  const rawId = String(row['id'] ?? '');
  const id =
    typeof space === 'string' ? rawId.slice(`${space}:`.length) : rawId;
  const gameId = row['g'];
  return {
    id,
    gameId: typeof gameId === 'string' ? gameId : null,
    timeControl: null,
    fen: '',
    result: res,
    startedAt: wireInstant(row['ts']),
  };
}

type FinishedAccumulator = {
  counts: RecordCounts;
  readonly recent: RecentItem[];
  readonly overallRows: Row[];
  readonly gameRows: Row[];
  readonly speedRows: Row[];
};

function appendFinishedRow(acc: FinishedAccumulator, row: Row): void {
  const kind = row['k'];
  if (kind === 's') {
    acc.counts = countsFromSummaryRow(row);
    return;
  }
  if (kind === 'r') {
    const item = recentItemFromFinishedRow(row);
    if (item !== null) acc.recent.push(item);
    return;
  }
  if (kind === 'o') acc.overallRows.push(row);
  else if (kind === 'g') acc.gameRows.push(row);
  else if (kind === 'p') acc.speedRows.push(row);
}

export function parseFinishedSummary(
  rows: readonly Row[],
  userId: string
): FinishedSummary {
  if (!isAggregatedRows(rows)) return { kind: 'raw', rows };
  const acc: FinishedAccumulator = {
    counts: EMPTY_COUNTS,
    recent: [],
    overallRows: [],
    gameRows: [],
    speedRows: [],
  };
  for (const row of rows) appendFinishedRow(acc, row);
  return {
    kind: 'sql',
    counts: acc.counts,
    recent: acc.recent,
    overall: boardFromRankedRows(acc.overallRows, userId),
    gameRows: acc.gameRows,
    speedRows: acc.speedRows,
  };
}

export function parseKeptSummary(rows: readonly Row[]): KeptSummary {
  if (!isAggregatedRows(rows)) return { kind: 'raw', rows };
  let counts = EMPTY_COUNTS;
  const recent: RecentItem[] = [];
  for (const row of rows) {
    if (row['k'] === 's') {
      counts = countsFromSummaryRow(row);
      continue;
    }
    if (row['k'] !== 'r') continue;
    const item = recentItemFromKeptRow(row);
    if (item !== null) recent.push(item);
  }
  return { kind: 'sql', counts, recent };
}

function createdAtIso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  return typeof value === 'string' ? value : '';
}

function compareFinishedGame(a: Row, b: Row): number {
  const ca = createdAtIso(a['created_at']);
  const cb = createdAtIso(b['created_at']);
  if (ca !== cb) return ca > cb ? -1 : 1;
  const ia = String(a['id'] ?? '');
  const ib = String(b['id'] ?? '');
  return ia < ib ? -1 : ia > ib ? 1 : 0;
}

export function finishedGamesFromSession(rows: readonly Row[]): readonly Row[] {
  return rows
    .filter(
      (row) =>
        (row['deleted_at'] === null || row['deleted_at'] === undefined) &&
        FINISHED_OUTCOMES.has(row['outcome'])
    )
    .sort(compareFinishedGame);
}

export function countsFromRawRows(
  rows: readonly Row[],
  userId: string
): RecordCounts {
  let won = 0;
  let drawn = 0;
  for (const row of rows) {
    const result = matchResultFor(finishedMatchOf(row), userId);
    if (result === 'draw') drawn += 1;
    else if (result === 'won') won += 1;
  }
  return { finished: rows.length, won, drawn };
}

function idWithoutSpaceOf(row: Row): string {
  const id = String(row['id']);
  const space = row['space_id'];
  return typeof space === 'string' ? id.slice(`${space}:`.length) : id;
}

export function recentFromRaw(
  rows: readonly Row[],
  userId: string
): RecentItem[] {
  return [...rows]
    .sort(compareFinishedGame)
    .slice(0, PROFILE_ACTIVITY_LIMIT)
    .map((row) => {
      const match = finishedMatchOf(row);
      const known = row['game_id'];
      return {
        id: idWithoutSpaceOf(row),
        gameId: typeof known === 'string' ? known : null,
        timeControl: match.time_control,
        fen: match.fen,
        result: matchResultFor(match, userId),
        startedAt: wireInstant(row['created_at']),
      };
    });
}

export function compareRecentItems(a: RecentItem, b: RecentItem): number {
  if (a.startedAt !== b.startedAt) return a.startedAt > b.startedAt ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function resolveRowGame(row: Row, gameOf: GameOf): string | null {
  const key = String(row['g'] ?? '');
  if (key.length > 0) return key;
  const fen = String(row['f'] ?? '');
  return fen.length > 0 ? gameOf({ time_control: null, fen }) : null;
}

function collectSpeedsByGame(speedRows: readonly Row[], gameOf: GameOf) {
  const speedsByGame = new Map<string, Set<ClockSpeed>>();
  const gameIds = new Set<string>();
  for (const row of speedRows) {
    const id = resolveRowGame(row, gameOf);
    if (id === null) continue;
    gameIds.add(id);
    const speedKey = String(row['sp'] ?? '');
    const speed = MULTIPLAYER_SPEEDS.find((value) => value === speedKey);
    if (speed === undefined) continue;
    let set = speedsByGame.get(id);
    if (set === undefined) {
      set = new Set();
      speedsByGame.set(id, set);
    }
    set.add(speed);
  }
  const orderedIds = [...gameIds]
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .slice(0, PROFILE_BOARD_LIMITS.games);
  return { orderedIds, speedsByGame };
}

function speedsForBoard(
  id: string,
  orderedIds: readonly string[],
  speedsByGame: Map<string, Set<ClockSpeed>>
): ClockSpeed[] | null {
  const played = speedsByGame.get(id) ?? new Set<ClockSpeed>();
  const speeds = MULTIPLAYER_SPEEDS.filter((s) => played.has(s));
  if (orderedIds.length < 2 && speeds.length < 2) return null;
  return speeds;
}

function directGameBoards(
  orderedIds: readonly string[],
  speedsByGame: Map<string, Set<ClockSpeed>>,
  gameRows: readonly Row[],
  userId: string
): MatchGameBoard[] {
  const rowsByGame = new Map<string, Row[]>();
  for (const row of gameRows) {
    const id = String(row['g'] ?? '');
    if (id.length === 0) continue;
    let list = rowsByGame.get(id);
    if (list === undefined) {
      list = [];
      rowsByGame.set(id, list);
    }
    list.push(row);
  }
  return orderedIds.flatMap((id) => {
    const speeds = speedsForBoard(id, orderedIds, speedsByGame);
    if (speeds === null) return [];
    return [
      {
        id,
        ...boardFromRankedRows(rowsByGame.get(id) ?? [], userId),
        ...(speeds.length > 1 ? { speeds } : {}),
      },
    ];
  });
}

function fallbackGameBoards(args: {
  readonly orderedIds: readonly string[];
  readonly speedsByGame: Map<string, Set<ClockSpeed>>;
  readonly gameRows: readonly Row[];
  readonly gameOf: GameOf;
  readonly userId: string;
}): MatchGameBoard[] {
  const { orderedIds, speedsByGame, gameRows, gameOf, userId } = args;
  const merged = new Map<
    string,
    Map<string, { wins: number; games: number }>
  >();
  for (const row of gameRows) {
    const id = resolveRowGame(row, gameOf);
    const person = String(row['p'] ?? '');
    if (id === null || person.length === 0) continue;
    let scores = merged.get(id);
    if (scores === undefined) {
      scores = new Map();
      merged.set(id, scores);
    }
    const prev = scores.get(person) ?? { wins: 0, games: 0 };
    prev.wins += Number(row['w'] ?? 0);
    prev.games += Number(row['n'] ?? 0);
    scores.set(person, prev);
  }
  return orderedIds.flatMap((id) => {
    const speeds = speedsForBoard(id, orderedIds, speedsByGame);
    if (speeds === null) return [];
    const ranked = rankEntries(
      [...(merged.get(id) ?? new Map())].map(([person, score]) => ({
        id: person,
        score: score.wins,
        games: score.games,
      }))
    );
    const standingOf = (entry: (typeof ranked)[number]) => ({
      person: entry.id,
      wins: entry.score,
      games: entry.games,
      rank: entry.rank,
    });
    const outside = ranked.find(
      (row, index) => index >= PROFILE_BOARD_LIMITS.players && row.id === userId
    );
    return [
      {
        id,
        entries: ranked.slice(0, PROFILE_BOARD_LIMITS.players).map(standingOf),
        ...(outside ? { outsideLeaders: standingOf(outside) } : {}),
        total: ranked.length,
        ...(speeds.length > 1 ? { speeds } : {}),
      },
    ];
  });
}

export function gameBoardsFromSql(
  summary: Extract<FinishedSummary, { readonly kind: 'sql' }>,
  gameOf: GameOf,
  userId: string
): MatchGameBoard[] {
  const hasFallback = summary.speedRows.some(
    (row) => String(row['g'] ?? '') === '' && String(row['f'] ?? '').length > 0
  );
  const { orderedIds, speedsByGame } = collectSpeedsByGame(
    summary.speedRows,
    gameOf
  );
  return hasFallback
    ? fallbackGameBoards({
        orderedIds,
        speedsByGame,
        gameRows: summary.gameRows,
        gameOf,
        userId,
      })
    : directGameBoards(orderedIds, speedsByGame, summary.gameRows, userId);
}

export function summarizeHeadToHead(args: {
  readonly rows: readonly Row[];
  readonly gameOf: GameOf;
  readonly one: string;
  readonly other: string;
}) {
  const { rows, gameOf, one, other } = args;
  const ends = rows.flatMap((row) =>
    row['game_id'] === null ? [] : [wireInstant(row['ended_at'])]
  );
  const games = new Map<string | null, HeadToHeadGame>();
  for (const row of rows) {
    const known = row['game_id'];
    const gameId =
      typeof known === 'string' ? known : gameOf(finishedMatchOf(row));
    const score = games.get(gameId) ?? NOTHING_PLAYED;
    games.set(gameId, {
      gameId,
      ...withGameBetween(score, finishedMatchOf(row), one, other),
    });
  }
  return {
    countedUntil: ends.sort().at(-1) ?? null,
    games: [...games.values()].sort(
      (a, b) =>
        b.played - a.played ||
        String(a.gameId).localeCompare(String(b.gameId), 'en')
    ),
  };
}

export type HiddenPlayers = () => Promise<ReadonlySet<string>>;

export function hiddenPlayers(ctx: QueryCtx, owner: string): HiddenPlayers {
  const read = async () => {
    const hidden = await ctx.db.query(hiddenPlayersSql(owner, ctx.env.actorId));
    return new Set(hidden.map((row) => String(row['person'])));
  };
  if (readSharedUserMultiplayerGames(ctx.db, owner, 'cached') === undefined)
    return read;
  const reading = read();
  void reading.catch(() => undefined);
  return () => reading;
}
