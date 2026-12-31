import sql from '@platform/sql-shared/sql';
import {
  GAME_SIDES,
  type GameSide,
} from '@platform/turn-game-shared/game-rules';
import {
  matchChoiceOf,
  stakesOf,
} from '@product/game-matchmaking-shared/match-choice';
import {
  matchDrawn,
  matchWinners,
} from '@product/game-matchmaking-shared/match-winners';
import {
  RATING_MAX,
  RATING_MIN,
} from '@product/game-matchmaking-shared/multiplayer-rating';
import { keptSessionOf } from '@product/game-session-app-module-shared/finished-sessions';
import { seatedIn } from '@product/game-session-app-module-shared/finished-sessions-query';
import { validDelta } from './history-filter';
import { sameEntries } from './history-identity';
import { createPersonalIndex, type PersonalGame } from './personal-history';

type RecordRow = {
  id: string;
  ended: string;
  game_id: string | null;
  record: string | null;
  outcome: string;
  winners: string | null;
  reason: string | null;
  stakes: string | null;
  time_control: string | null;
  moves: string | null;
} & Record<'white_id' | 'black_id' | 'red_id' | 'blue_id', string | null> &
  Record<
    'white_rating' | 'black_rating' | 'red_rating' | 'blue_rating',
    string | null
  > &
  Record<
    | 'white_rating_diff'
    | 'black_rating_diff'
    | 'red_rating_diff'
    | 'blue_rating_diff',
    number | null
  >;

export function personalRecords(owner: string) {
  const mine = seatedIn(owner);
  return sql<RecordRow>`SELECT 'match:' || id AS id, updated_at AS ended, NULL AS game_id, NULL AS record,
    outcome, winners, reason, stakes, time_control, substr(pgn,1,512) AS moves,
    white_id, black_id, red_id, blue_id, white_rating, black_rating, red_rating, blue_rating,
    white_rating_diff, black_rating_diff, red_rating_diff, blue_rating_diff
    FROM chess_multiplayer_games WHERE ${mine} AND deleted_at IS NULL AND outcome NOT IN ('aborted','ongoing')
    UNION ALL
    SELECT 'space:' || id, ended_at, game_id, record, outcome, winners, NULL, NULL, NULL, NULL,
    white_id, black_id, red_id, blue_id, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL
    FROM game_finished_sessions WHERE ${mine} AND deleted_at IS NULL
    ORDER BY 2 DESC, id`;
}

export type HistoryCatalog = {
  readonly title: (id: string) => string;
  readonly standard: string;
  readonly opening: (moves: string | readonly string[]) => string | null;
  readonly variant: (position: string) => string | undefined;
};

function rating(text: string | null) {
  if (!text || !/^\d{1,5}\??$/.test(text)) return undefined;
  const n = Number.parseInt(text, 10);
  return n >= RATING_MIN && n <= RATING_MAX ? n : undefined;
}

function ratingChange(
  row: RecordRow,
  side: GameSide,
  game: string,
  start: number | undefined
) {
  if (stakesOf(row) !== 'rated' || start === undefined) return;
  const choice = matchChoiceOf(row.time_control);
  const delta = row[`${side}_rating_diff`];
  if (!choice || !validDelta(delta)) return;
  return {
    pool: game + ' · ' + choice.ratingPool.split(':').at(-1),
    start,
    delta,
  };
}

function opponents(
  row: RecordRow,
  owner: string,
  side: GameSide,
  game: string
) {
  const others = GAME_SIDES.filter((s) => s !== side && row[`${s}_id`]);
  const people = others.flatMap((s) => {
    const id = row[`${s}_id`];
    return id && !id.startsWith('deleted:') && id !== owner ? [id] : [];
  });
  const start = rating(row[`${side}_rating`]);
  const rivals = others.map((s) => rating(row[`${s}_rating`]));
  const highest =
    rivals.length && rivals.every((n) => n !== undefined)
      ? Math.max(...rivals)
      : undefined;
  return {
    people,
    strength:
      start === undefined || highest === undefined
        ? undefined
        : highest > start
          ? 'stronger'
          : highest < start
            ? 'weaker'
            : 'equal',
    rating: ratingChange(row, side, game, start),
  };
}

function resultFor(row: RecordRow, side: GameSide) {
  if (row.outcome === 'unscored') return 'unscored';
  if (matchDrawn(row)) return 'draw';
  return matchWinners(row).includes(side) ? 'won' : 'lost';
}

function gameOf(row: RecordRow, catalog: HistoryCatalog) {
  const control = row.time_control;
  const gameId =
    row.game_id ??
    (control?.includes('/') ? control.split('/')[0] : undefined) ??
    catalog.standard;
  return gameId;
}
function clockOf(
  session: ReturnType<typeof keptSessionOf>,
  control: string | null
) {
  const choice = matchChoiceOf(control);
  return session
    ? session.minutes
      ? `${session.minutes}+${session.increment}`
      : 'Untimed'
    : (choice?.clock?.id.split('/').at(-1) ?? (choice ? 'Untimed' : undefined));
}
function details(row: RecordRow, catalog: HistoryCatalog, standard: boolean) {
  const session = row.game_id ? keptSessionOf(row) : null;
  const variant =
    standard && session ? catalog.variant(session.fen) : undefined;
  const named = standard && variant === undefined;
  const moves = named
    ? (session?.moves.slice(0, 24).map((m) => m.san) ?? row.moves)
    : null;
  return {
    flag:
      row.reason === 'timeout' ||
      session?.outcome.endsWith(' wins on time') === true,
    opening: moves ? (catalog.opening(moves) ?? undefined) : undefined,
    clock: clockOf(session, row.time_control),
    variant,
  };
}

function facts(
  row: RecordRow,
  owner: string,
  catalog: HistoryCatalog
): PersonalGame | undefined {
  const side = GAME_SIDES.find((s) => row[`${s}_id`] === owner);
  if (!side || !owner) return;
  const gameId = gameOf(row, catalog);
  const game = catalog.title(gameId);
  const standard = gameId === catalog.standard;
  const { flag, opening, clock, variant } = details(row, catalog, standard);
  const result = resultFor(row, side);
  return {
    id: row.id,
    at: Date.parse(row.ended),
    game,
    ...opponents(row, owner, side, game),
    result,
    imported: false,
    timedOut: result === 'lost' && flag,
    colour: standard ? side : undefined,
    opening,
    clock,
    variant,
  };
}

export function personalRecordsIndex(owner: string, catalog: HistoryCatalog) {
  const index = createPersonalIndex();
  const cache = new Map<string, { raw: RecordRow; game: PersonalGame }>();
  return (
    rows: readonly RecordRow[],
    imports: readonly PersonalGame[] = []
  ) => {
    const all: PersonalGame[] = [];
    const seen = new Set<string>();
    for (const raw of rows) {
      seen.add(raw.id);
      const old = cache.get(raw.id);
      if (old && (old.raw === raw || sameEntries([old.raw], [raw]))) {
        all.push(old.game);
        continue;
      }
      const game = facts(raw, owner, catalog);
      if (game) {
        cache.set(raw.id, { raw, game });
        all.push(game);
      }
    }
    for (const id of cache.keys()) if (!seen.has(id)) cache.delete(id);
    if (imports.length) {
      all.push(...imports);
      all.sort((a, b) => b.at - a.at);
    }
    return index.replace(all);
  };
}
