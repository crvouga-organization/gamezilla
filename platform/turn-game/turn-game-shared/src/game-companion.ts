import { assert } from '@platform/assert-shared/singleton';
import type { BotDifficulty, GameSide, RecordedMove } from './game-rules';
import type { HintStep } from './hint-area';

export const MOVE_GRADES = [
  'brilliant',
  'great',
  'best',
  'excellent',
  'good',
  'book',
  'forced',
  'inaccuracy',
  'mistake',
  'miss',
  'blunder',
] as const;

export type MoveGrade = (typeof MOVE_GRADES)[number];

const TURNING: ReadonlySet<MoveGrade> = new Set<MoveGrade>([
  'brilliant',
  'great',
  'miss',
  'mistake',
  'blunder',
]);

const REGRETTED: ReadonlySet<MoveGrade> = new Set<MoveGrade>([
  'inaccuracy',
  'miss',
  'mistake',
  'blunder',
]);

export function isRegretted(grade: MoveGrade): boolean {
  return REGRETTED.has(grade);
}

export function isNotable(grade: MoveGrade): boolean {
  return TURNING.has(grade) || REGRETTED.has(grade);
}

export const COMPANION_MOODS = [
  'calm',
  'pleased',
  'delighted',
  'kind',
  'curious',
  'thinking',
  'surprised',
  'concerned',
  'alarmed',
] as const;

export type CompanionMood = (typeof COMPANION_MOODS)[number];

export type CompanionWords = {
  readonly message: string;
  readonly mood: CompanionMood;
};

export type CompanionRemark = {
  readonly topic: string;
  readonly subject?: string;
  readonly cells?: readonly string[];
  readonly minimumTurns: 0 | 1 | 2 | 4;
  readonly tone: 'praise' | 'critique' | 'guide';
  readonly mood: CompanionMood;
  readonly lines: readonly string[];
  readonly repeatLines?: readonly string[];
  readonly once?: boolean;
};

export type BetterMove = {
  readonly action: string;
  readonly label: string;
};

export type ReviewPhase = 'opening' | 'middlegame' | 'endgame';
export type MoveVerdict = CompanionWords & {
  readonly phase?: ReviewPhase | undefined;
  readonly centipawnLoss?: number | undefined;
  readonly ply: number;
  readonly side: GameSide;
  readonly label: string;
  readonly grade: MoveGrade;
  readonly firstSeatShare: number;
  readonly score: string;
  readonly accuracy: number;
  readonly better: (BetterMove & { readonly reason: string }) | null;
  readonly remarks: readonly CompanionRemark[];
};

export type GameReviewer = {
  readonly total: number;
  readonly think: () => boolean;
  readonly next: () => MoveVerdict | null;
};

export type CompanionSuggestion = BetterMove & {
  readonly steps: readonly HintStep[];
};

export type HintRequest = {
  readonly position: string;
  readonly privateHand: string | null;
};

export type HintSearch = {
  readonly think: () => boolean;
  readonly found: () => CompanionSuggestion | null;
};

export type ReviewRequest = {
  readonly privateHand?: string | null;
  readonly moves: readonly RecordedMove[];
  readonly viewer: GameSide | null;
  readonly from?: number;
  readonly quick?: boolean;
};

export type ReviewedOutcome = 'won' | 'lost' | 'drawn';

export type RecapRequest = {
  readonly id: string;
  readonly viewer: GameSide | null;
  readonly outcome: ReviewedOutcome | null;
  readonly verdicts: readonly MoveVerdict[];
};

export type CompanionHabits = Readonly<Record<string, number>>;

export type CompanionTasks = {
  readonly prepare?: () => void;
  readonly review: (
    request: ReviewRequest,
    emit: (verdict: MoveVerdict) => void,
    done: (complete: boolean) => void
  ) => (() => void) | null;
  readonly suggest: (
    position: string,
    done: (suggestion: CompanionSuggestion | null) => void
  ) => (() => void) | null;
  readonly reply: (
    position: string,
    strength: BotDifficulty,
    random: () => number,
    done: (action: string | null) => void
  ) => (() => void) | null;
};

export type GameCompanion = {
  readonly tasks?: CompanionTasks;
  readonly review: (request: ReviewRequest) => GameReviewer;
  readonly suggest: (position: string) => CompanionSuggestion | null;
  readonly searchHint?: (request: HintRequest) => HintSearch;
  readonly greet: (habits: CompanionHabits) => CompanionRemark;
  readonly watch: (position: string) => readonly CompanionRemark[];
  readonly outlook: (position: string, viewer: GameSide) => CompanionRemark;
  readonly reading: (id: string) => CompanionWords;
  readonly recap: (request: RecapRequest) => CompanionWords;
};

export type SideReview = {
  readonly phaseAccuracy?: Partial<Record<ReviewPhase, number>>;
  readonly averageLoss?: number;
  readonly side: GameSide;
  readonly accuracy: number | null;
  readonly grades: Readonly<Record<MoveGrade, number>>;
};

function noGrades(): Record<MoveGrade, number> {
  return {
    brilliant: 0,
    great: 0,
    best: 0,
    excellent: 0,
    good: 0,
    book: 0,
    forced: 0,
    inaccuracy: 0,
    mistake: 0,
    miss: 0,
    blunder: 0,
  };
}

function gameAccuracy(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const reciprocalSum = values.reduce(
    (sum, value) => sum + 1 / Math.max(value, 1),
    0
  );
  assert.positive(
    reciprocalSum,
    'harmonic mean reciprocal sum must be positive'
  );
  const harmonic = values.length / reciprocalSum;
  return Math.round(((mean + harmonic) / 2) * 10) / 10;
}

function breakdown(moves: readonly MoveVerdict[]) {
  const phaseAccuracy: Partial<Record<ReviewPhase, number>> = {};
  const losses = moves.flatMap((m) => m.centipawnLoss ?? []);
  for (const phase of ['opening', 'middlegame', 'endgame'] as const) {
    const scores = moves
      .filter((m) => m.phase === phase)
      .map((m) => m.accuracy);
    const accuracy = gameAccuracy(scores);
    if (accuracy !== null) phaseAccuracy[phase] = accuracy;
  }
  return {
    ...(Object.keys(phaseAccuracy).length ? { phaseAccuracy } : {}),
    ...(losses.length > 0
      ? {
          averageLoss: Math.round(
            losses.reduce((a, b) => a + b, 0) / losses.length
          ),
        }
      : {}),
  };
}

export function sideReview(
  verdicts: readonly MoveVerdict[],
  side: GameSide
): SideReview {
  const own = verdicts.filter((verdict) => verdict.side === side);
  const grades = noGrades();
  for (const verdict of own) grades[verdict.grade] += 1;
  return {
    side,
    ...breakdown(own),
    accuracy: gameAccuracy(own.map((verdict) => verdict.accuracy)),
    grades,
  };
}

export function keyMoments(
  verdicts: readonly MoveVerdict[],
  side?: GameSide
): readonly number[] {
  return verdicts
    .filter(
      (verdict) =>
        TURNING.has(verdict.grade) &&
        (side === undefined || verdict.side === side)
    )
    .map((verdict) => verdict.ply);
}

export type BotSearch = (
  turn: {
    position: string;
    strength: BotDifficulty;
    hand: string | null;
    random: () => number;
  },
  done: (move: string | null) => void
) => (() => void) | null;

export type PracticeLadder<Key extends string> = readonly {
  readonly key: Key;
  readonly rating: number;
}[];

export function practiceGap(wins: number, draws: number, losses: number) {
  assert.nonNegativeInteger(wins, 'wins must count games');
  assert.nonNegativeInteger(draws, 'draws must count games');
  assert.nonNegativeInteger(losses, 'losses must count games');
  assert.positiveInteger(
    wins + draws + losses,
    'play the adjacent levels first'
  );
  const higher = 2 * wins + draws + 1;
  const lower = 2 * losses + draws + 1;
  assert.positiveInteger(lower, 'the extra draw guarantees a half point');
  return Math.round(40 * Math.log10(higher / lower)) * 10;
}
