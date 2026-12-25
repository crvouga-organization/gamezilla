import type {
  GameCueTransition,
  TableCue,
} from '@platform/turn-game-shared/game-cue';
import { decodeConnectFour } from './connect-four';

export function connectFourCues(
  transition: GameCueTransition
): readonly TableCue[] {
  if (transition.before === null) return [];
  const before = decodeConnectFour(transition.before);
  const after = decodeConnectFour(transition.after);
  if (after.steps.length !== before.steps.length + 1) return [];
  const latest = after.steps.at(-1);
  return latest?.kind === 'pop' ? ['push', 'land'] : ['drop', 'land'];
}
