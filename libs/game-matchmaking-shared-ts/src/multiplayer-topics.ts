import type { Topic } from '@pkgs/pubsub-root-shared-ts/topic';
import sql, { join } from '@pkgs/sql-root-shared-ts/sql';
import { rememberRead } from '@pkgs/sync-engine-shared-ts/define-mutation';
import type { MutationDb } from '@pkgs/sync-engine-shared-ts/mutations-types';
import type { TopicMapCtx } from '@pkgs/sync-engine-shared-ts/topic-map';
import type { QueryRow } from '@pkgs/sync-engine-shared-ts/v2';

type HostedSpaceRow = { readonly id: string; readonly host_member_id: string };

function isHostedSpaceRows(value: unknown): value is HostedSpaceRow[] {
  return Array.isArray(value);
}

function readHostedSpacesForOwners(
  db: MutationDb,
  ids: readonly string[]
): Promise<HostedSpaceRow[]> {
  const sorted: readonly string[] = [...ids].sort();
  return rememberRead(
    db,
    `mp:spaces:${sorted.join(',')}`,
    () =>
      db.query(
        sql<HostedSpaceRow>`SELECT id,host_member_id FROM spaces WHERE host_member_id IN (${join(sorted)}) AND stopped_at IS NULL AND ended_at IS NULL AND deleted_at IS NULL`
      ),
    isHostedSpaceRows
  );
}

export function prefetchMultiplayerTopics(
  db: MutationDb,
  owners: readonly string[]
): Promise<HostedSpaceRow[]> {
  const ids = [...new Set(owners.filter((id) => id.length > 0))];
  return ids.length === 0
    ? Promise.resolve([])
    : readHostedSpacesForOwners(db, ids);
}

type ActiveMatchPeersRow = {
  readonly owner_id: string;
  readonly white_id: string | null;
  readonly black_id: string | null;
  readonly red_id: string | null;
  readonly blue_id: string | null;
};

type GamePlayerSpaceRow = {
  readonly owner_id: string;
  readonly space_id: string | null;
};

type BatchGamePlayerSpaceRow = GamePlayerSpaceRow & {
  readonly game_id: string;
};

export async function multiplayerTopicsForGameId(
  gameId: string,
  db?: MutationDb
): Promise<readonly Topic[]> {
  if (db === undefined || gameId.length === 0) return [];
  const rows = await db.query(
    sql<GamePlayerSpaceRow>`SELECT p.owner_id,s.id AS space_id FROM chess_multiplayer_players AS p LEFT JOIN spaces AS s ON s.host_member_id=p.owner_id AND s.stopped_at IS NULL AND s.ended_at IS NULL AND s.deleted_at IS NULL WHERE p.game_id=${gameId} AND p.deleted_at IS NULL`
  );
  const topics = new Set<Topic>();
  for (const row of rows) {
    if (row.owner_id) topics.add(`user:${row.owner_id}`);
    if (row.space_id) topics.add(`room:${row.space_id}`);
  }
  return [...topics];
}

export async function multiplayerTopicsForGameIds(
  gameIds: readonly string[],
  db?: MutationDb
): Promise<ReadonlyMap<string, readonly Topic[]>> {
  const unique: readonly string[] = [
    ...new Set(gameIds.filter((id) => id.length > 0)),
  ];
  if (db === undefined || unique.length === 0) return new Map();
  const rows = await db.query(
    sql<BatchGamePlayerSpaceRow>`SELECT p.game_id,p.owner_id,s.id AS space_id FROM chess_multiplayer_players AS p LEFT JOIN spaces AS s ON s.host_member_id=p.owner_id AND s.stopped_at IS NULL AND s.ended_at IS NULL AND s.deleted_at IS NULL WHERE p.game_id IN (${join(unique)}) AND p.deleted_at IS NULL`
  );
  const byGame = new Map<string, Set<Topic>>();
  for (const row of rows) {
    let topics = byGame.get(row.game_id);
    if (topics === undefined) {
      topics = new Set();
      byGame.set(row.game_id, topics);
    }
    if (row.owner_id) topics.add(`user:${row.owner_id}`);
    if (row.space_id) topics.add(`room:${row.space_id}`);
  }
  return new Map([...byGame.entries()].map(([id, set]) => [id, [...set]]));
}

export async function multiplayerTopics(
  owners: readonly string[],
  db?: MutationDb
): Promise<readonly Topic[]> {
  return (await multiplayerTopicsByRow([owners], db))[0] ?? [];
}

export async function multiplayerTopicsByRow(
  ownersByRow: readonly (readonly string[])[],
  db?: MutationDb
): Promise<readonly (readonly Topic[])[]> {
  const people = ownersByRow.map((owners) => [
    ...new Set(owners.filter((id) => id.length > 0)),
  ]);
  const ids: readonly string[] = [...new Set(people.flat())];
  const spaces =
    db === undefined || ids.length === 0
      ? []
      : await readHostedSpacesForOwners(db, ids);
  return people.map((owners): Topic[] => [
    ...owners.map((id): Topic => `user:${id}`),
    ...spaces
      .filter((space) => owners.includes(space.host_member_id))
      .map((space): Topic => `room:${space.id}`),
  ]);
}

function peerIdsOfMatch(row: ActiveMatchPeersRow): readonly string[] {
  return [row.white_id, row.black_id, row.red_id, row.blue_id].filter(
    (id): id is string =>
      typeof id === 'string' && id.length > 0 && id !== row.owner_id
  );
}

export async function profileMatchPeerTopicsByRow(
  rows: readonly QueryRow[],
  ctx: TopicMapCtx,
  db?: MutationDb
): Promise<readonly (readonly Topic[])[]> {
  if (db === undefined || rows.length === 0) return rows.map(() => []);
  const rowIds = rows.map((row) => {
    const value = row['id'];
    return typeof value === 'string' && value.length > 0 ? value : ctx.actorId;
  });
  const ids: readonly string[] = [
    ...new Set(rowIds.filter((id) => id.length > 0)),
  ];
  if (ids.length === 0) return rows.map(() => []);
  const matches = await db.query(
    sql<ActiveMatchPeersRow>`SELECT p.owner_id,g.white_id,g.black_id,g.red_id,g.blue_id FROM chess_multiplayer_players AS p INNER JOIN chess_multiplayer_games AS g ON g.id=p.game_id WHERE p.deleted_at IS NULL AND g.deleted_at IS NULL AND p.owner_id IN (${join(ids)})`
  );
  const byUser = new Map<string, Set<Topic>>();
  for (const match of matches) {
    let topics = byUser.get(match.owner_id);
    if (topics === undefined) {
      topics = new Set();
      byUser.set(match.owner_id, topics);
    }
    for (const peerId of peerIdsOfMatch(match)) topics.add(`user:${peerId}`);
  }
  return rowIds.map((id) => [...(byUser.get(id) ?? [])]);
}
