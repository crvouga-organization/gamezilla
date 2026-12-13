import { RoomPuzzleStage } from '@libs/game-puzzle-client-ts/content-attempt-story.example';
import type { RelayProps } from './sokoban-relay-board';
import { useWarehousePuzzles } from './sokoban-room-puzzles';

export function RelayView(props: RelayProps) {
  const pack = useWarehousePuzzles(props);
  return <RoomPuzzleStage pack={pack} />;
}
