import { rulesChooseTurn } from '@platform/turn-game-shared/matched-turns';
import {
  useGamePresentation,
  useTurnGames,
} from '@product/turn-game-client/turn-games-context';
import type { GameReplayMove } from './game-replay-screen-view';
import { replayTime } from './replay-time';
import type { GameHistoryRecord } from './use-game-records';

export function useReplayMoves() {
  const rules = useTurnGames();
  const presentation = useGamePresentation();
  return (record: GameHistoryRecord): readonly GameReplayMove[] => {
    const turns = rules.turnsForPosition(record.position);
    const game = presentation(record.position);
    const alternating =
      turns !== undefined &&
      !rulesChooseTurn(turns, record.position) &&
      turns.hands === undefined;
    const seats = record.participants.map((participant) => ({
      sideLabel: game.sideLabel(participant.side),
      participant: { gameId: game.id, side: participant.side },
    }));
    return record.moves.map((move, index) => {
      const time = replayTime(record, index);
      const actual = seats.find(
        (s) => s.participant.side === (time?.side ?? move.side)
      );
      const seat =
        actual ??
        (alternating && seats.length > 0
          ? seats[index % seats.length]
          : undefined);
      return {
        label: move.label,
        ...seat,
        time:
          time && actual ? { ...time, sideLabel: actual.sideLabel } : undefined,
      };
    });
  };
}
