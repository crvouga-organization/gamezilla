import { assert } from '@platform/assert-shared/singleton';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql, { bulk, ident, idents, type Value } from '@platform/sql-shared/sql';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { Chess } from 'chess.js';

const DAY_MS = 86_400_000;
const DAYS_IN_A_YEAR = 365;
export const MATCHES_IN_A_YEAR = 120;
const SPACES_IN_A_YEAR = 72;
export const PUZZLES_IN_A_YEAR = DAYS_IN_A_YEAR;

const A_LONG_GAME =
  '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 6. Re1 b5 7. Bb3 d6 8. c3 O-O 9. h3 Nb8 10. d4 Nbd7 11. Nbd2 Bb7 12. Bc2 Re8 13. Nf1 Bf8 14. Ng3 g6 15. a4 c5 16. d5 c4 17. Bg5 h6 18. Be3 Nc5 19. Qd2 h5 20. Bg5 Be7 21. Ra3 Nfd7 22. Bxe7 Rxe7 23. Rea1 Qb6 24. Ne2 a5 25. axb5 Qxb5 26. Nc1 Rb8 27. R3a2 Ba8 28. Qe3 Nb6 29. Nb3';

type Row = Readonly<Record<string, Value>>;
type Earlier = { readonly place: number; readonly at: string };
type Past = {
  readonly db: SqlClient;
  readonly person: string;
  readonly nowMs: number;
};

function spreadOverTheYear(nowMs: number, times: number): readonly Earlier[] {
  assert.inRange(times, 1, 1_000, 'a year holds a bounded number of copies');
  return Array.from({ length: times }, (_, index) => ({
    place: index + 1,
    at: new Date(
      nowMs - (DAYS_IN_A_YEAR * DAY_MS * (index + 1)) / times
    ).toISOString(),
  }));
}

function rowsWith(
  { db }: Past,
  table: string,
  column: string,
  value: Value
): Promise<readonly Row[]> {
  return db.query(sql<Row>`
    SELECT * FROM ${ident(table)}
    WHERE ${ident(column)} = ${value} ORDER BY id`);
}

async function copyRows(
  { db }: Past,
  table: string,
  rows: readonly Row[],
  copies: readonly ((row: Row) => Row)[]
): Promise<void> {
  assert.nonEmptyArray(rows, 'a year of play copies what was played before');
  const columns = Object.keys(rows[0] ?? {});
  const written = copies.flatMap((change) =>
    rows.map((row) => {
      const copy = { ...row, ...change(row) };
      return columns.map((column) => copy[column]);
    })
  );
  await db.run(sql`
    INSERT INTO ${ident(table)} (${idents(columns)}) VALUES ${bulk(written)}`);
}

function marked(value: Value, { place }: Earlier): string {
  return `${String(value)}-${String(place)}`;
}

const written = ({ at }: Earlier) => ({ created_at: at, updated_at: at });

async function earlierMatches(past: Past): Promise<void> {
  const { person, nowMs } = past;
  const times = spreadOverTheYear(nowMs, MATCHES_IN_A_YEAR);
  const game = new Chess();
  game.loadPgn(A_LONG_GAME);
  const revision = game.history().length;
  const rival = ({ place }: Earlier) => `rival-${String(place)}-of-${person}`;
  const [profiles, asWhite, asBlack] = await Promise.all([
    rowsWith(past, 'profile', 'id', person),
    rowsWith(past, 'chess_multiplayer_games', 'white_id', person),
    rowsWith(past, 'chess_multiplayer_games', 'black_id', person),
  ]);
  await copyRows(
    past,
    'profile',
    profiles,
    times.map((time) => () => ({
      id: rival(time),
      username: rival(time),
      username_norm: rival(time),
    }))
  );
  await copyRows(
    past,
    'chess_multiplayer_games',
    [...asWhite, ...asBlack].slice(0, 1),
    times.map((time) => (row) => ({
      ...written(time),
      id: `${marked(row['id'], time)}-${person}`,
      match_id: `${marked(row['match_id'], time)}-${person}`,
      white_id: row['white_id'] === person ? person : rival(time),
      black_id: row['black_id'] === person ? person : rival(time),
      pgn: A_LONG_GAME,
      fen: game.fen(),
      revision,
    }))
  );
}

async function earlierSpaces(past: Past): Promise<void> {
  const times = spreadOverTheYear(past.nowMs, SPACES_IN_A_YEAR);
  const hosted = await rowsWith(past, 'spaces', 'host_member_id', past.person);
  const stopped = hosted.filter((space) => space['stopped_at'] !== null);
  const members = await rowsWith(
    past,
    'spaces_users',
    'space_id',
    stopped[0]?.['id']
  );
  await copyRows(
    past,
    'spaces',
    stopped.slice(0, 1),
    times.map((time) => (row) => ({
      ...written(time),
      id: marked(row['id'], time),
      stopped_at: time.at,
    }))
  );
  await copyRows(
    past,
    'spaces_users',
    members,
    times.map((time) => (row) => ({
      ...written(time),
      id: marked(row['id'], time),
      space_id: marked(row['space_id'], time),
    }))
  );
}

async function earlierPuzzles(past: Past): Promise<void> {
  const times = spreadOverTheYear(past.nowMs, PUZZLES_IN_A_YEAR);
  for (const table of [
    'chess_puzzle_interactions',
    'chess_puzzle_rating_events',
  ])
    await copyRows(
      past,
      table,
      await rowsWith(past, table, 'owner_id', past.person),
      times.map((time) => (row) => ({
        ...written(time),
        id: marked(row['id'], time),
        puzzle_id: marked(row['puzzle_id'], time),
        at: time.at,
        ...(table === 'chess_puzzle_interactions' ? { activity_order: 0 } : {}),
      }))
    );
}

const EARLIER = {
  matches: earlierMatches,
  spaces: earlierSpaces,
  puzzles: earlierPuzzles,
};

export async function seedAYearOfPlay(
  { harness }: ProductHarness,
  person: string,
  what: keyof typeof EARLIER
): Promise<void> {
  const db = harness.serverSql.sqlClient;
  await EARLIER[what]({ db, person, nowMs: harness.clock.now() });
  await db.run(sql`
    UPDATE sync_engine_topic_seq SET n = n + 1
    WHERE sync_engine_topic_seq.id LIKE ${`%${person}%`}`);
}
