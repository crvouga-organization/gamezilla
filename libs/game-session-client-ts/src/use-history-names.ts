import { useSpacePeople } from '@libs/spaces-client-ts/use-space-people';
import { createMemo } from 'solid-js';
import type { GameHistoryRow } from './game-history-screen-view';
export function useHistoryNames(
  query: () => string,
  rows: () => readonly GameHistoryRow[]
) {
  const people = useSpacePeople(() =>
    !query().trim()
      ? []
      : [
          ...new Set(
            rows()
              .flatMap((row) => row.players.map((player) => player.person))
              .filter(Boolean)
          ),
        ]
  );
  return createMemo(
    () => new Map(people().map((person) => [person.id, person.name]))
  );
}
