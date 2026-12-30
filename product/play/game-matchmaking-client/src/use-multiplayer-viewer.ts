import type {
  MultiplayerGame,
  MultiplayerSide,
} from '@product/game-matchmaking-shared/game-state';
import { matchWinners } from '@product/game-matchmaking-shared/match-winners';
import {
  multiplayerOwner,
  multiplayerSideOf,
  multiplayerSides,
} from '@product/game-matchmaking-shared/multiplayer-roster';
import { sideNames } from '@product/game-session-client/side-names';
import { type Accessor, createMemo } from 'solid-js';
import type { MultiplayerViewer } from './multiplayer-seat';
import { shownProfileId, useShownName } from './use-shown-name';

const WINNER_SLOTS = [0, 1, 2] as const;

function namedWinners(game: MultiplayerGame, myId: string): readonly string[] {
  const winners = matchWinners(game).map((side) =>
    multiplayerOwner(game, side)
  );
  return winners.length > 1 ? winners.filter((id) => id !== myId) : winners;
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
  const opponentName = useShownName(() => shownProfileId(game(), other()));
  const winners = createMemo(() => namedWinners(game(), myId()));
  const names = WINNER_SLOTS.map((slot) =>
    useShownName(() => winners()[slot] ?? '')
  );
  const winnerName = (): string => {
    const shown = winners().map((_, slot) => names[slot]?.() ?? '');
    return shown.includes('') ? '' : sideNames(shown);
  };
  const viewer = (): MultiplayerViewer => ({
    myId: myId(),
    participant: participant(),
    opponentName: opponentName(),
    opponentRating: game()[`${other()}_rating`] ?? '',
  });
  return { ownSide, participant, viewer, winnerName };
}
