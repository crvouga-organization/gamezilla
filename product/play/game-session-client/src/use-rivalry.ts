import { createQuery } from '@platform/sync-engine-client/create-query';
import {
  drawRegion,
  queryRegion,
} from '@platform/sync-engine-snapshots-client/query-region';
import { findPositionRules } from '@platform/turn-game-shared/game-capabilities';
import {
  type HeadToHead,
  headToHead,
} from '@product/game-matchmaking-shared/profile-match-queries';
import {
  finishedMatchOf,
  headToHeadTotal,
  withGameBetween,
} from '@product/game-matchmaking-shared/profile-match-standings';
import { sessionResult } from '@product/game-session-app-module-shared/finished-sessions';
import {
  type GameSession,
  type GameSessionSide,
  gameSessionPersonSide,
  gameSessionSeatedPeople,
} from '@product/game-session-shared/game-session-state';
import { useTurnGames } from '@product/turn-game-client/turn-games-context';
import { type Accessor, createMemo } from 'solid-js';

export type Rivalry = {
  readonly side: GameSessionSide;
  readonly won: number;
  readonly lost: number;
};

function rivalAt(game: GameSession | null, me: string): string | null {
  if (game === null) return null;
  const people = gameSessionSeatedPeople(game);
  const [rival, ...more] = people.filter((person) => person !== me);
  return rival !== undefined && more.length === 0 && people.includes(me)
    ? rival
    : null;
}

export function useRivalry(
  game: Accessor<GameSession | null>,
  myId: Accessor<string>
): Accessor<Rivalry | null> {
  const known = useTurnGames();
  const rival = createMemo(() => rivalAt(game(), myId()));
  const record = createMemo(() => {
    const userId = rival();
    return userId === null ? null : createQuery(headToHead, () => ({ userId }));
  });
  const after = (
    finished: GameSession,
    person: string,
    { countedUntil, games }: HeadToHead
  ): Rivalry | null => {
    if (finished.status !== 'completed' || finished.endedAt === null)
      return null;
    const side = gameSessionPersonSide(finished, person);
    const rules = findPositionRules(known, finished.fen);
    if (side === null || rules === undefined) return null;
    const before = headToHeadTotal(games);
    const counted =
      countedUntil !== null && finished.endedAt <= Date.parse(countedUntil);
    const { won, lost, drawn } = counted
      ? before
      : withGameBetween(
          before,
          finishedMatchOf(sessionResult(finished, rules)),
          myId(),
          person
        );
    return won + lost + drawn === 0 ? null : { side, won, lost };
  };
  return createMemo(() => {
    const finished = game();
    const person = rival();
    const read = record()?.();
    if (finished === null || person === null || read === undefined) return null;
    return drawRegion(
      queryRegion(read, (value) => value),
      {
        reading: () => null,
        notDownloaded: () => null,
        denied: () => null,
        ready: ({ values }) => after(finished, person, values),
      }
    );
  });
}
