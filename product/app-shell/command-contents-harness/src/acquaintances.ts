import type { Contents, Row } from './database';

const isKept = (row: Row): boolean => row['deleted_at'] === null;

const ENDS = ['deleted_at', 'ended_at', 'stopped_at'] as const;

export const isOver = (space: Row): boolean =>
  ENDS.some((end) => space[end] !== null);

const kept = (contents: Contents, table: string): readonly Row[] =>
  [...(contents.get(table)?.values() ?? [])].filter(isKept);

type Pair = readonly [one: string, other: string];

const areAmong = (people: readonly unknown[], pair: Pair): boolean =>
  pair.every((person) => people.includes(person));

const areFriends = (contents: Contents, pair: Pair): boolean =>
  kept(contents, 'friends_friendships').some((row) =>
    areAmong([row['user_low'], row['user_high']], pair)
  );

function shareASpace(contents: Contents, pair: Pair): boolean {
  const seats = Map.groupBy(
    kept(contents, 'spaces_users'),
    (seat) => seat['space_id']
  );
  return kept(contents, 'spaces').some((space) => {
    if (isOver(space)) return false;
    const seated = seats.get(space['id']) ?? [];
    return areAmong(
      [
        space['host_member_id'],
        space['host_account_id'],
        ...seated.map((seat) => seat['user_id']),
      ],
      pair
    );
  });
}

const SEATS = ['white_id', 'black_id', 'red_id', 'blue_id'] as const;

function playedLast(contents: Contents, pair: Pair): boolean {
  const [, other] = pair;
  const matches = contents.get('chess_multiplayer_games');
  return kept(contents, 'chess_multiplayer_players').some((player) => {
    if (player['owner_id'] !== other) return false;
    const match = matches?.get(String(player['game_id']));
    return (
      match !== undefined &&
      isKept(match) &&
      areAmong(
        SEATS.map((seat) => match[seat]),
        pair
      )
    );
  });
}

export function hearsOf(
  contents: Contents,
  listener: string,
  person: string
): boolean {
  const pair: Pair = [listener, person];
  return (
    listener === person ||
    areFriends(contents, pair) ||
    shareASpace(contents, pair) ||
    playedLast(contents, pair)
  );
}
