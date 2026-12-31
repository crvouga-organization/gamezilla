import type { Topic } from '@platform/pubsub-shared/topic';
import sql, { join } from '@platform/sql-shared/sql';
import type { MutationDb } from '@platform/sync-engine-shared/mutations-types';
import type { QueryRow } from '@platform/sync-engine-shared/v2';
import { cameIntoSpaceSql } from './actor-visible-spaces-sql';

const NOBODY: readonly Topic[] = [];

const userTopic = (id: string): Topic => `user:${id}`;

const textOf = (row: QueryRow, column: string): string =>
  String(row[column] ?? '');

export function spaceHosts(space: QueryRow): readonly string[] {
  const hosts = [
    textOf(space, 'host_member_id'),
    textOf(space, 'host_account_id'),
  ];
  return [...new Set(hosts.filter((id) => id.length > 0))];
}

function isOnlyAdded(seat: QueryRow): boolean {
  const joined = seat['joined'];
  return (
    seat['deleted_at'] == null &&
    (joined === false || joined === 0) &&
    Number(seat['participation_revision']) === 0
  );
}

async function friendTopicsByPerson(
  db: MutationDb | undefined,
  people: readonly string[]
): Promise<ReadonlyMap<string, readonly Topic[]>> {
  const byPerson = new Map<string, Topic[]>();
  if (db === undefined || people.length === 0) return byPerson;
  for (const person of people) byPerson.set(person, []);
  const friendships = await db.query(
    sql<{ readonly user_low: string; readonly user_high: string }>`
      SELECT user_low, user_high FROM friends_friendships
      WHERE deleted_at IS NULL
        AND (user_low IN (${join(people)}) OR user_high IN (${join(people)}))
    `
  );
  for (const { user_low: low, user_high: high } of friendships) {
    byPerson.get(low)?.push(userTopic(high));
    byPerson.get(high)?.push(userTopic(low));
  }
  return byPerson;
}

async function hostTopicsBySpace(
  db: MutationDb | undefined,
  spaceIds: readonly string[]
): Promise<ReadonlyMap<string, readonly Topic[]>> {
  if (db === undefined || spaceIds.length === 0) return new Map();
  const spaces = await db.query(
    sql<QueryRow>`
      SELECT id, host_member_id, host_account_id FROM spaces
      WHERE id IN (${join(spaceIds)})
    `
  );
  return new Map(
    spaces.map((space) => [
      textOf(space, 'id'),
      spaceHosts(space).map(userTopic),
    ])
  );
}

const distinct = (ids: readonly string[]): readonly string[] => [
  ...new Set(ids.filter((id) => id.length > 0)),
];

export async function seatAudience(
  seats: readonly QueryRow[],
  db: MutationDb | undefined
): Promise<readonly (readonly Topic[])[]> {
  const cameIn = seats.map((seat) =>
    isOnlyAdded(seat) ? '' : textOf(seat, 'user_id')
  );
  const ofNobody = seats.map((seat) =>
    textOf(seat, 'user_id').length > 0 ? '' : textOf(seat, 'space_id')
  );
  const [friends, hosts] = await Promise.all([
    friendTopicsByPerson(db, distinct(cameIn)),
    hostTopicsBySpace(db, distinct(ofNobody)),
  ]);
  return seats.map((seat, index) => {
    const spaceId = textOf(seat, 'space_id');
    const userId = textOf(seat, 'user_id');
    return [
      ...(spaceId.length > 0 ? [`room:${spaceId}`] : []),
      ...(userId.length > 0 ? [userTopic(userId)] : []),
      ...(friends.get(cameIn[index] ?? '') ?? NOBODY),
      ...(hosts.get(ofNobody[index] ?? '') ?? NOBODY),
    ];
  });
}

export async function spaceAudience(
  space: QueryRow,
  db: MutationDb
): Promise<readonly Topic[]> {
  const spaceId = textOf(space, 'id');
  const [host = '', otherHost = host] = spaceHosts(space);
  const rows = await db.query(
    sql<{ readonly id: string }>`
      WITH seated AS (
        SELECT su.user_id AS id, CASE WHEN ${cameIntoSpaceSql()} THEN 1 ELSE 0 END AS came_in
        FROM spaces_users AS su
        WHERE su.space_id = ${spaceId} AND su.user_id IS NOT NULL
      ),
      people AS (
        SELECT CAST(${host} AS TEXT) AS id
        UNION
        SELECT CAST(${otherHost} AS TEXT) AS id
        UNION
        SELECT seated.id FROM seated WHERE seated.came_in = 1
      )
      SELECT seated.id FROM seated
      UNION
      SELECT f.user_high AS id
      FROM people INNER JOIN friends_friendships AS f ON f.user_low = people.id
      WHERE f.deleted_at IS NULL
      UNION
      SELECT f.user_low AS id
      FROM people INNER JOIN friends_friendships AS f ON f.user_high = people.id
      WHERE f.deleted_at IS NULL
    `
  );
  return [...spaceHosts(space), ...rows.map(({ id }) => id)].map(userTopic);
}
