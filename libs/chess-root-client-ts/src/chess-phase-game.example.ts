import { present } from '@pkgs/assert-root-shared-ts/present';
import { reviewPhase } from '@pkgs/chess-companion-shared-ts/game-review';
import type {
  GameReviewer,
  MoveGrade,
  MoveVerdict,
  ReviewRequest,
} from '@pkgs/turn-game-shared-ts/game-companion';
import { chessCompanion } from './chess-companion';
import { chessStanding } from './chess-standing';

type RecordedVerdict = readonly [
  action: string,
  grade: MoveGrade,
  whiteShare: number,
  accuracy: number,
  centipawnLoss: number | null,
  score: string,
];

const RECORDED: readonly RecordedVerdict[] = [
  ['e2e4', 'book', 0.51, 99.6, 1, '+0.2'],
  ['e7e5', 'book', 0.51, 100, 0, '+0.2'],
  ['g1f3', 'book', 0.52, 100, 0, '+0.2'],
  ['d7d6', 'book', 0.55, 88.7, 29, '+0.5'],
  ['d2d4', 'book', 0.53, 93.2, 17, '+0.3'],
  ['c8g4', 'good', 0.56, 86.6, 35, '+0.7'],
  ['d4e5', 'best', 0.57, 100, 0, '+0.8'],
  ['g4f3', 'best', 0.56, 100, 0, '+0.7'],
  ['d1f3', 'best', 0.57, 100, 0, '+0.8'],
  ['d6e5', 'best', 0.58, 100, 0, '+0.9'],
  ['f1c4', 'best', 0.59, 100, 0, '+1.0'],
  ['g8f6', 'good', 0.61, 91.3, 23, '+1.3'],
  ['f3b3', 'best', 0.63, 100, 0, '+1.5'],
  ['d8e7', 'excellent', 0.65, 92.3, 21, '+1.7'],
  ['b1c3', 'good', 0.6, 81.1, 54, '+1.1'],
  ['c7c6', 'excellent', 0.61, 99.2, 2, '+1.2'],
  ['c1g5', 'good', 0.56, 81.1, 52, '+0.6'],
  ['b7b5', 'best', 0.55, 100, 0, '+0.6'],
  ['c3b5', 'inaccuracy', 0.49, 75.5, 68, '-0.1'],
  ['c6b5', 'best', 0.49, 100, 0, '-0.1'],
  ['c4b5', 'excellent', 0.48, 95.2, 12, '-0.2'],
  ['b8d7', 'great', 0.48, 100, 0, '-0.2'],
  ['e1c1', 'excellent', 0.48, 99.2, 2, '-0.2'],
  ['a8d8', 'inaccuracy', 0.54, 75.4, 68, '+0.5'],
  ['d1d7', 'excellent', 0.57, 100, 0, '+0.7'],
  ['d8d7', 'best', 0.6, 100, 0, '+1.1'],
  ['h1d1', 'great', 0.72, 100, 0, '+2.6'],
  ['e7e6', 'best', 0.86, 100, 0, '+4.9'],
  ['b5d7', 'great', 0.86, 100, 0, '+4.9'],
  ['f6d7', 'mistake', 1, 52.3, null, 'M2'],
  ['b3b8', 'best', 1, 100, null, 'M1'],
  ['d7b8', 'forced', 1, 100, null, 'M1'],
  ['d1d8', 'best', 1, 100, null, '1–0'],
];

export const PHASE_GAME_ACTIONS = RECORDED.map(([action]) => action);

function reviewRecorded(request: ReviewRequest): GameReviewer {
  const verdicts = RECORDED.map(
    ([, grade, whiteShare, accuracy, loss, score], index): MoveVerdict => {
      const move = present(request.moves[index], 'the recorded move');
      return {
        ply: index + 1,
        side: index % 2 === 0 ? 'white' : 'black',
        label: move.label,
        grade,
        phase: reviewPhase(move.before),
        firstSeatShare: whiteShare,
        score: chessStanding({ score, whiteShare }),
        accuracy,
        centipawnLoss: loss ?? undefined,
        better: null,
        message: '',
        mood: 'calm',
        remarks: [],
      };
    }
  );
  let read = 0;
  return {
    total: verdicts.length,
    think: () => true,
    next: () => verdicts[read++] ?? null,
  };
}

export const recordedChessCompanion = {
  ...chessCompanion,
  review: reviewRecorded,
};
