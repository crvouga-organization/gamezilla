import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { CompanionMood } from '@pkgs/turn-game-shared-ts/game-companion';
import type { ObservationKind } from './observation-policy';

export type PuzzleObservation =
  | ObservationKind
  | 'checkmate'
  | 'progress'
  | 'hint'
  | 'review';

const READY = [
  'What’s the strongest move here? Take your time.',
  'Start with the checks and captures.',
  'Something good is hiding here.',
  'Which of their pieces is in trouble?',
  'Look for the move they’d least like to see.',
] as const;

const WRONG = [
  'Not that one. What’s their best answer to it?',
  'Good thought, but there’s something stronger.',
  'Not quite. Try a check or a capture.',
  'Close. Have another look at the whole board.',
] as const;

const CHECKMATE = [
  'Checkmate. Nowhere left for their king to go.',
  'Checkmate. What a clean finish.',
  'Checkmate. Your attack landed right on target.',
] as const;

const SOLVED = [
  'Solved. Well played.',
  'That’s it. You saw the whole line.',
  'Got it. Nicely done.',
  'Clean solve. On to the next one.',
] as const;

const PROGRESS = [
  'Right so far. Keep that line going.',
  'That’s the idea. Now find the follow-up.',
  'Clean move. Now finish the sequence.',
] as const;

const CHECK = [
  'You’re in check. Deal with that first.',
  'Your king is in check. Get out safely.',
] as const;

const MISSED_MATE = [
  'There’s a checkmate here. Can you find it?',
  'You can end this now. Check their king.',
] as const;

const WATCH = [
  'That’s right. Now watch their reply.',
  'Clean move. Here comes their answer.',
] as const;

const LINES = {
  ready: READY,
  wrong: WRONG,
  checkmate: CHECKMATE,
  solved: SOLVED,
  progress: PROGRESS,
  check: CHECK,
  'missed mate': MISSED_MATE,
  watch: WATCH,
} as const;

const MOODS: Readonly<Record<PuzzleObservation, CompanionMood>> = {
  ready: 'thinking',
  progress: 'pleased',
  hint: 'curious',
  review: 'calm',
  check: 'concerned',
  'missed mate': 'curious',
  'hanging piece': 'concerned',
  'knight fork': 'concerned',
  wrong: 'kind',
  solved: 'pleased',
  checkmate: 'delighted',
  revealed: 'kind',
  skipped: 'calm',
  unavailable: 'concerned',
};

export function puzzleWords(
  topic: keyof typeof LINES,
  chooser: string
): string {
  const lines = LINES[topic];
  assert.positiveInteger(
    lines.length,
    'puzzle commentary line bank must be non-empty'
  );
  const seed = [...chooser].reduce(
    (sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 9973,
    0
  );
  return lines[seed % lines.length] ?? lines[0];
}

export function puzzleMood(kind: PuzzleObservation): CompanionMood {
  return MOODS[kind];
}
