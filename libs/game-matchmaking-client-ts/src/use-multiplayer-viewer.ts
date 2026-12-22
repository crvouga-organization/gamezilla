import type {
  MultiplayerGame,
  MultiplayerSide,
} from '@libs/game-matchmaking-shared-ts/game-state';
import { winnersOf } from '@libs/game-matchmaking-shared-ts/matched-outcome';
import {
  multiplayerOwner,
  multiplayerSideOf,
  multiplayerSides,
} from '@libs/game-matchmaking-shared-ts/multiplayer-roster';
import { sideNames } from '@libs/game-session-client-ts/side-names';
import { type Accessor, createMemo, mapArray } from 'solid-js';
import type { MultiplayerViewer } from './multiplayer-seat';
import { useShownName } from './use-shown-name';

function useWinnerName(game: Accessor<MultiplayerGame>): Accessor<string> {
  const winners = mapArray(
    () =>
      winnersOf(game().outcome).map((side) => multiplayerOwner(game(), side)),
    (person) => useShownName(() => person)
  );
  return createMemo(() => {
    const names = winners().map((name) => name());
    return names.includes('') ? '' : sideNames(names);
  });
}

export function useMultiplayerViewer(
  game: Accessor<MultiplayerGame>,
  myId: Accessor<string>
) {
  const ownSide = (): MultiplayerSide =>
    multiplayerSideOf(game(), myId()) ?? 'white';
  const participant = (): boolean => multiplayerSideOf(game(), myId()) !== null;
  const other = (): MultiplayerSide =>
    multiplayerSides(game()).find((side) => side !== ownSide()) ?? 'black';
  const opponentName = useShownName(() => multiplayerOwner(game(), other()));
  const winnerName = useWinnerName(game);
  const viewer = (): MultiplayerViewer => ({
    myId: myId(),
    participant: participant(),
    opponentName: opponentName(),
    opponentRating: game()[`${other()}_rating`] ?? '',
  });
  return { ownSide, participant, viewer, winnerName };
}
