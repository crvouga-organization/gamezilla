import { RoomPuzzleStage } from '@product/game-ui-client/game-activity';
import type { RelayProps } from './sokoban-relay-board';
import type { PublishPuzzle } from './sokoban-relay-editor';
import { useWarehousePuzzles } from './sokoban-room-puzzles';

export function RelayView(props: RelayProps & { publish: PublishPuzzle }) {
  const pack = useWarehousePuzzles(props, props.publish);
  return <RoomPuzzleStage pack={pack} />;
}
