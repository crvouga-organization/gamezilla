import type { GameRecordMetadata } from '@platform/turn-game-shared/game-rules';
import { decodeBattleshipPosition, roundLabel } from './battleship-position';

export function battleshipRecord(
  position: string,
  _history: string,
  metadata: GameRecordMetadata
): string {
  const { actions, mode } = decodeBattleshipPosition(position);
  return JSON.stringify({
    game: 'battleship',
    ruleset: mode?.includes('!')
      ? mode + '-v4'
      : mode
        ? `${mode}-10x10-v2`
        : 'classic-10x10-v1',
    metadata,
    position: position.split('~', 1)[0],
    shots: actions.map(roundLabel),
  });
}
