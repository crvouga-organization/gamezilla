import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql, { join, type Sql } from '@platform/sql-shared/sql';
import { EVEN_TIMING } from './even-timing';

const DAY_MS = 86_400_000;
const REMEMBERED_DAYS = 90;
const LATEST_MATCHES = 20;
const FEWEST_EVEN_MATCHES = 3;
const LONGEST_QUEUE = 50;

type QueuedPerson = {
  readonly person: string;
  readonly reporters: number;
  readonly last_reported_at: string | Date | null;
  readonly even_matches: number;
  readonly measured_matches: number;
};

type QueuedMatch = { readonly person: string; readonly game_id: string };

export type FairPlayQueueEntry = Omit<QueuedPerson, 'last_reported_at'> & {
  readonly last_reported_at: string | null;
  readonly matches: readonly string[];
};

const timedEvenly = sql`median_ms >= ${EVEN_TIMING.medianMs}
  AND spread_permille <= ${EVEN_TIMING.spreadPermille}
  AND quick_permille <= ${EVEN_TIMING.quickPermille}`;

function queuedPeople(since: string): Sql<QueuedPerson> {
  return sql<QueuedPerson>`
    WITH reported AS (
      SELECT subject_id, COUNT(DISTINCT reporter_id) AS reporters,
        MAX(created_at) AS last_reported_at
      FROM chess_multiplayer_reports
      WHERE subject_id IS NOT NULL AND created_at > ${since}
      GROUP BY subject_id
    ), latest AS (
      SELECT owner_id, median_ms, spread_permille, quick_permille,
        CAST(ROW_NUMBER() OVER (
          PARTITION BY owner_id ORDER BY created_at DESC, game_id
        ) AS INTEGER) AS place
      FROM chess_multiplayer_thinking_times
      WHERE owner_id IS NOT NULL AND created_at > ${since}
    ), timed AS (
      SELECT owner_id, COUNT(*) AS measured,
        SUM(CASE WHEN ${timedEvenly} THEN 1 ELSE 0 END) AS even
      FROM latest WHERE place <= ${LATEST_MATCHES} GROUP BY owner_id
    ), people AS (
      SELECT subject_id AS person FROM reported
      UNION
      SELECT owner_id FROM timed WHERE even >= ${FEWEST_EVEN_MATCHES}
    )
    SELECT person,
      CAST(COALESCE(reporters, 0) AS INTEGER) AS reporters,
      last_reported_at,
      CAST(COALESCE(even, 0) AS INTEGER) AS even_matches,
      CAST(COALESCE(measured, 0) AS INTEGER) AS measured_matches
    FROM people
    LEFT JOIN reported ON subject_id = person
    LEFT JOIN timed ON owner_id = person
    ORDER BY reporters DESC, even_matches DESC, person`;
}

function queuedMatches(
  people: readonly string[],
  since: string
): Sql<QueuedMatch> {
  const listed = join(people.map((person) => sql`${person}`));
  return sql<QueuedMatch>`
    SELECT subject_id AS person, game_id FROM chess_multiplayer_reports
    WHERE subject_id IN (${listed}) AND created_at > ${since}
    UNION
    SELECT owner_id, game_id FROM chess_multiplayer_thinking_times
    WHERE owner_id IN (${listed}) AND created_at > ${since} AND ${timedEvenly}
    ORDER BY game_id`;
}

export async function fairPlayQueue(
  tx: SqlTx,
  now: Date
): Promise<readonly FairPlayQueueEntry[]> {
  const since = new Date(
    now.getTime() - REMEMBERED_DAYS * DAY_MS
  ).toISOString();
  const everyone = await tx.query(queuedPeople(since));
  const people = everyone.slice(0, LONGEST_QUEUE);
  if (people.length === 0) return [];
  const matches = await tx.query(
    queuedMatches(
      people.map(({ person }) => person),
      since
    )
  );
  return people.map((queued) => ({
    ...queued,
    last_reported_at:
      queued.last_reported_at === null
        ? null
        : new Date(queued.last_reported_at).toISOString(),
    matches: matches
      .filter(({ person }) => person === queued.person)
      .map(({ game_id }) => game_id),
  }));
}
