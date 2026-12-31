import type { RecordedMove } from '@platform/turn-game-shared/game-rules';
import { DEFAULT_POSITION, SEVEN_TAG_ROSTER } from 'chess.js';
import { EngineReplay } from './engine-replay';
import type { Repetitions } from './repetitions';

const STANDARD_TAGS = `${Object.entries(SEVEN_TAG_ROSTER)
  .map(([tag, value]) => `[${tag} "${value}"]`)
  .join('\n')}\n\n`;

export type StoredGame = {
  readonly moves: RecordedMove[];
  readonly repetitions: Repetitions;
};

function standardPgn(moves: readonly RecordedMove[]): string {
  const text = moves.map(({ label }, ply) =>
    ply % 2 === 0 ? `${ply / 2 + 1}. ${label}` : label
  );
  return `${STANDARD_TAGS}${text.join(' ')} *`;
}

export function readStoredGame(
  position: string,
  history: string
): StoredGame | null {
  if (!history.startsWith(STANDARD_TAGS)) return null;
  const replay = new EngineReplay(DEFAULT_POSITION);
  if (!replay.readAll(history.slice(STANDARD_TAGS.length))) return null;
  return replay.position === position && standardPgn(replay.moves) === history
    ? replay
    : null;
}
