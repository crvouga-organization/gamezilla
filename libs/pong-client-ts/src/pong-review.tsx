import { pongConfig } from '@libs/pong-shared-ts/pong-config';
import { pongPositionCodec } from '@libs/pong-shared-ts/pong-game';
import {
  otherPongSide,
  type PongSide,
  type PongState,
} from '@libs/pong-shared-ts/pong-state';
import {
  pointValue,
  suddenDeathTarget,
  winsPointTarget,
} from '@libs/pong-shared-ts/pong-variant';
import { t } from '@lingui/core/macro';
import type {
  CompanionHabits,
  CompanionMood,
  CompanionRemark,
  CompanionSuggestion,
  CompanionWords,
  GameCompanion,
  MoveGrade,
  MoveVerdict,
  RecapRequest,
  ReviewRequest,
} from '@pkgs/turn-game-shared-ts/game-companion';
import type {
  GameSide,
  RecordedMove,
} from '@pkgs/turn-game-shared-ts/game-rules';

const config = pongConfig();

function toGameSide(side: PongSide): GameSide {
  return side === 'left' ? 'white' : 'black';
}

function toPongSide(side: GameSide): PongSide {
  return side === 'white' ? 'left' : 'right';
}

function pointsRemaining(state: PongState, side: PongSide): number {
  if (state.winner === side) return 0;
  if (state.winner !== null) return 99;
  const rival = otherPongSide(side);
  if (state.variant?.scoring === 'deuce') {
    const cap = suddenDeathTarget(state);
    const gap = state.score[side] - state.score[rival];
    if (state.score[side] >= cap - 1 && gap >= 0) return 1;
    const toTarget = Math.max(1, state.targetScore - state.score[side]);
    const toLead = Math.max(1, 2 - gap);
    return Math.min(
      Math.max(1, cap - state.score[side]),
      Math.max(toTarget, toLead)
    );
  }
  return Math.max(1, state.targetScore - state.score[side]);
}

function leftWinShare(state: PongState): number {
  if (state.winner === 'left') return 1;
  if (state.winner === 'right') return 0;
  const needLeft = pointsRemaining(state, 'left');
  const needRight = pointsRemaining(state, 'right');
  const diff = needRight - needLeft;
  const scale = Math.max(1, Math.sqrt(Math.max(needLeft, needRight)));
  const raw = 1 / (1 + Math.exp((-diff * 1.45) / scale));
  return Math.max(0.04, Math.min(0.96, raw));
}

type PointAssessment = {
  readonly grade: MoveGrade;
  readonly accuracy: number;
  readonly mood: CompanionMood;
  readonly topic: string;
  readonly tone: CompanionRemark['tone'];
  readonly message: string;
};

function assessment(
  grade: MoveGrade,
  accuracy: number,
  mood: CompanionMood,
  topic: string
): Omit<PointAssessment, 'tone' | 'message'> {
  return { grade, accuracy, mood, topic };
}

function assessPoint(
  before: PongState,
  after: PongState,
  scorer: PongSide
): PointAssessment {
  const rival = otherPongSide(scorer);
  const score = `${after.score.left}–${after.score.right}`;
  const paddles = Math.max(0, after.feedback.paddles - before.feedback.paddles);
  const swing = after.score[scorer] - before.score[scorer];
  const savedMatch = winsPointTarget(
    before,
    rival,
    before.score[rival] + pointValue(before)
  );
  if (after.winner === scorer) {
    return {
      ...assessment('brilliant', 100, 'delighted', 'paddleMatch'),
      tone: 'praise',
      message: t`Point ${score} closes out the match cleanly.`,
    };
  }
  if (savedMatch) {
    return {
      ...assessment('great', 95, 'pleased', 'paddleBehind'),
      tone: 'praise',
      message: t`Match point saved to reach ${score}.`,
    };
  }
  const tookLead =
    before.score[scorer] < before.score[rival] &&
    after.score[scorer] > after.score[rival];
  if (tookLead) {
    return {
      ...assessment('great', 93, 'pleased', 'paddleAhead'),
      tone: 'praise',
      message: t`Lead swung back to ${score}.`,
    };
  }
  if (paddles >= 6 || swing >= 2) {
    return {
      ...assessment('best', 91, 'pleased', 'paddleRally'),
      tone: 'praise',
      message: t`Long exchange won cleanly at ${score}.`,
    };
  }
  if (before.servingToward === scorer) {
    return {
      ...assessment('best', 88, 'pleased', 'paddleAhead'),
      tone: 'praise',
      message: t`Return broke serve for ${score}.`,
    };
  }
  const ahead = after.score[scorer] > after.score[rival];
  return {
    ...assessment('good', 84, 'calm', ahead ? 'paddleAhead' : 'paddleCenter'),
    tone: 'guide',
    message: t`Steady point to make it ${score}.`,
  };
}

function judgePoint(move: RecordedMove, ply: number): MoveVerdict | null {
  const before = pongPositionCodec.decode(move.before);
  const after = pongPositionCodec.decode(move.after);
  if (before === null || after === null) return null;
  const leftScored = after.score.left > before.score.left;
  const rightScored = after.score.right > before.score.right;
  if (!leftScored && !rightScored) return null;
  const scorer: PongSide = leftScored ? 'left' : 'right';
  const verdict = assessPoint(before, after, scorer);
  const score = `${after.score.left}–${after.score.right}`;
  const remarks: readonly CompanionRemark[] = [
    {
      topic: verdict.topic,
      minimumTurns: 0,
      tone: verdict.tone,
      mood: verdict.mood,
      lines: [verdict.message],
    },
  ];
  return {
    ply,
    side: toGameSide(scorer),
    label: move.label || score,
    grade: verdict.grade,
    firstSeatShare: leftWinShare(after),
    score,
    accuracy: verdict.accuracy,
    better: null,
    remarks,
    message: verdict.message,
    mood: verdict.mood,
  };
}

function mirrorY(rawY: number): number {
  const minY = config.ballRadius;
  const span = config.height - config.ballRadius * 2;
  const wrapped = (((rawY - minY) % (2 * span)) + 2 * span) % (2 * span);
  return minY + (wrapped <= span ? wrapped : 2 * span - wrapped);
}

function suggestLine(position: string): CompanionSuggestion | null {
  const state = pongPositionCodec.decode(position);
  if (state?.phase !== 'playing' || state.ball.vx === 0) return null;
  const targetSide: PongSide = state.ball.vx < 0 ? 'left' : 'right';
  const faceX =
    targetSide === 'left'
      ? config.paddleInset + config.paddleWidth / 2 + config.ballRadius
      : config.width -
        config.paddleInset -
        config.paddleWidth / 2 -
        config.ballRadius;
  const dt = Math.max(0, (faceX - state.ball.x) / state.ball.vx);
  const aimY = mirrorY(state.ball.y + state.ball.vy * dt);
  const target = Math.max(0, Math.min(1, aimY / config.height));
  const label =
    aimY < config.height * 0.38
      ? t`Track high`
      : aimY > config.height * 0.62
        ? t`Track low`
        : t`Hold center`;
  return {
    action: String(Math.round(target * 1000)),
    label,
    steps: [label],
  };
}

function pongReading(id: string): CompanionWords {
  switch (id) {
    case 'paddleRally':
      return {
        message: t`Faster rallies tighten reaction windows. Meet the ball early and reset.`,
        mood: 'curious',
      };
    case 'paddleAhead':
      return {
        message: t`Holding a lead rewards calm returns to open corners.`,
        mood: 'pleased',
      };
    case 'paddleBehind':
      return {
        message: t`Protect center court first and play one clean return at a time.`,
        mood: 'kind',
      };
    case 'paddleMatch':
      return {
        message: t`Match point multiplies pressure. Trust steady middle contact.`,
        mood: 'thinking',
      };
    default:
      return {
        message: t`Re-center after each hit so both top and bottom corners stay reachable.`,
        mood: 'calm',
      };
  }
}

function pongOutlook(position: string, viewer: GameSide): CompanionRemark {
  const state = pongPositionCodec.decode(position);
  if (state === null) {
    return {
      topic: 'paddleCenter',
      minimumTurns: 0,
      tone: 'guide',
      mood: 'calm',
      lines: [t`Track the ball path and recover to center.`],
    };
  }
  const own = toPongSide(viewer);
  const rival = otherPongSide(own);
  const matchPoint =
    winsPointTarget(state, own, state.score[own] + pointValue(state)) ||
    winsPointTarget(state, rival, state.score[rival] + pointValue(state));
  if (matchPoint) {
    return {
      topic: 'paddleMatch',
      minimumTurns: 0,
      tone: 'guide',
      mood: 'thinking',
      lines: [t`Match point ahead. Keep your returns calm and centered.`],
    };
  }
  if (state.score[own] > state.score[rival]) {
    return {
      topic: 'paddleAhead',
      minimumTurns: 0,
      tone: 'praise',
      mood: 'pleased',
      lines: [t`You are ahead. Hold center between hits.`],
    };
  }
  if (state.score[own] < state.score[rival]) {
    return {
      topic: 'paddleBehind',
      minimumTurns: 0,
      tone: 'guide',
      mood: 'kind',
      lines: [t`One rally at a time. Recover to middle court cleanly.`],
    };
  }
  return {
    topic: 'paddleCenter',
    minimumTurns: 0,
    tone: 'guide',
    mood: 'calm',
    lines: [t`Level game. Watch the bounce and stay balanced.`],
  };
}

function pongWatch(position: string): readonly CompanionRemark[] {
  const state = pongPositionCodec.decode(position);
  if (state?.winner !== null) return [];
  const speed = Math.hypot(state.ball.vx, state.ball.vy);
  const remarks: CompanionRemark[] = [];
  if (speed >= config.ballSpeed * 1.45) {
    remarks.push({
      topic: 'paddleRally',
      minimumTurns: 0,
      tone: 'guide',
      mood: 'curious',
      lines: [t`Ball speed is climbing. Move early rather than chasing late.`],
    });
  }
  return remarks;
}

function pongRecap({ outcome, verdicts }: RecapRequest): CompanionWords {
  const greatCount = verdicts.filter(
    (entry) =>
      entry.grade === 'brilliant' ||
      entry.grade === 'great' ||
      entry.grade === 'best'
  ).length;
  if (outcome === 'won') {
    return {
      message:
        greatCount > 0
          ? t`Clean match win with ${greatCount} decisive rally swings.`
          : t`Steady control carried you through the match.`,
      mood: 'delighted',
    };
  }
  if (outcome === 'lost') {
    return {
      message: t`Good effort. Recover toward center sooner between fast exchanges.`,
      mood: 'kind',
    };
  }
  return {
    message: t`Match review ready across all ${verdicts.length} scored points.`,
    mood: 'calm',
  };
}

function createPongReviewer(request: ReviewRequest) {
  const start = Math.max(0, request.from ?? 0);
  const verdicts: MoveVerdict[] = [];
  for (let index = start; index < request.moves.length; index += 1) {
    const move = request.moves[index];
    if (move === undefined) continue;
    const verdict = judgePoint(move, index + 1);
    if (verdict !== null) verdicts.push(verdict);
  }
  let cursor = 0;
  return {
    total: verdicts.length,
    think: () => false,
    next: () => {
      if (cursor >= verdicts.length) return null;
      const verdict = verdicts[cursor] ?? null;
      cursor += 1;
      return verdict;
    },
  };
}

export const pongCompanion: GameCompanion = {
  review: createPongReviewer,
  suggest: suggestLine,
  greet: (_habits: CompanionHabits) => ({
    topic: 'paddleCenter',
    minimumTurns: 0,
    tone: 'guide',
    mood: 'calm',
    lines: [t`Stay patient in center court and read the angles early.`],
  }),
  watch: pongWatch,
  outlook: pongOutlook,
  reading: pongReading,
  recap: pongRecap,
};
