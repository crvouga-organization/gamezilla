import { RoomPuzzleStage } from '@platform/game-ui-client/game-activity';
import type { RelayProps } from './sokoban-relay-board';
import { useWarehousePuzzles } from './sokoban-room-puzzles';

export function RelayView(props: RelayProps) {
  const pack = useWarehousePuzzles(props);
  return <RoomPuzzleStage pack={pack} />;
}
