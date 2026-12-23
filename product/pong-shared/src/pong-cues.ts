import type {
  GameCueTransition,
  TableCue,
} from '@platform/turn-game-shared/game-cue';
import { pongPositionCodec } from './pong-game';
import type { PongState } from './pong-state';

type Feedback = PongState['feedback'];

const FEEDBACK_CUES: readonly (readonly [keyof Feedback, TableCue])[] = [
  ['paddles', 'bounce-paddle'],
  ['walls', 'bounce-wall'],
  ['points', 'point'],
  ['serves', 'serve'],
];

function grew(before: Feedback, after: Feedback, key: keyof Feedback): boolean {
  return after[key] > before[key];
}

function pickups(state: PongState) {
  return state.stats?.collected ?? 0;
}
export function pongCues(transition: GameCueTransition): readonly TableCue[] {
  if (transition.before === null) return [];
  const before = pongPositionCodec.decode(transition.before);
  const after = pongPositionCodec.decode(transition.after);
  if (before === null || after === null) return [];
  const cues: TableCue[] = FEEDBACK_CUES.filter(([key]) =>
    grew(before.feedback, after.feedback, key)
  ).map(([, cue]) => cue);
  if ((after.variant?.obstacles ?? 0) > (before.variant?.obstacles ?? 0)) {
    cues.push(after.variant?.arena === 'portals' ? 'pair-connected' : 'hit');
  }
  if (pickups(after) > pickups(before)) cues.push('pair-connected');
  return cues;
}
