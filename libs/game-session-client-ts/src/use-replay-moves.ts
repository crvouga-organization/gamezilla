import {
  useGamePresentation,
  useTurnGames,
} from '@pkgs/turn-game-client-ts/turn-games-context';
import { rulesChooseTurn } from '@pkgs/turn-game-shared-ts/game-rules';
import type { GameReplayMove } from './game-replay-screen-view';
import type { GameHistoryRecord } from './use-game-records';

export function useReplayMoves() {
  const rules = useTurnGames();
  const presentation = useGamePresentation();
  return (record: GameHistoryRecord): readonly GameReplayMove[] => {
    const turns = rules.turnsForPosition(record.position);
    const game = presentation(record.position);
    if (
      turns === undefined ||
      rulesChooseTurn(turns, record.position) ||
      turns.hands !== undefined
    )
      return record.moves.map((move) => ({ label: move.label }));
    const seats = record.participants.map((participant) => ({
      sideLabel: game.sideLabel(participant.side),
      participant: { gameId: game.id, side: participant.side },
    }));
    return record.moves.map((move, index) => ({
      label: move.label,
      ...seats[index % seats.length],
    }));
  };
}
