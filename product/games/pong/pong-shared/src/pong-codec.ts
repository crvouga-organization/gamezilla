import type { SimulationCodec } from '@platform/turn-game-shared/simulation';
import type { Arcade } from './pong-arcade';
import type { PongConfig } from './pong-config';
import type { PongPaddle, PongState } from './pong-state';
import { otherPongSide } from './pong-state';
import { isPongStateShape } from './pong-state-guard';
import {
  effectivePongConfig,
  type PongVariant,
  pointValue,
  suddenDeathTarget,
  winsPointTarget,
} from './pong-variant';

function scoresUnderTarget(state: PongState): boolean {
  if (state.variant?.scoring === 'survival')
    return state.feedback.points < state.targetScore;
  return (
    !winsPointTarget(state, 'left', state.score.left) &&
    !winsPointTarget(state, 'right', state.score.right)
  );
}

function feedbackMatchesScore(state: PongState): boolean {
  const { feedback, score, variant } = state;
  if (feedback.serves > feedback.points + 1) return false;
  const sum = score.left + score.right;
  if (!variant) return sum === feedback.points;
  if (
    variant.best > feedback.paddles ||
    (variant.curve !== 0 && !variant.rally)
  )
    return false;
  if (variant.scoring !== 'rally') return sum === feedback.points;
  return validBonus(state, sum - feedback.points);
}

function validBonus(state: PongState, bonus: number): boolean {
  const { feedback, score } = state;
  return (
    bonus >= 0 &&
    bonus <= feedback.points * 2 &&
    bonus * 2 <= feedback.paddles &&
    (state.phase === 'playing' ||
      !feedback.points ||
      score[otherPongSide(state.servingToward)] >= pointValue(state))
  );
}

function ballCentered(state: PongState, config: PongConfig): boolean {
  return (
    state.ball.x === config.width / 2 &&
    state.ball.y === config.height / 2 &&
    state.ball.vx === 0 &&
    state.ball.vy === 0
  );
}

function playingPhaseValid(state: PongState, config: PongConfig): boolean {
  return (
    scoresUnderTarget(state) &&
    state.winner === null &&
    state.countdown === 0 &&
    Math.hypot(state.ball.vx, state.ball.vy) >= config.ballSpeed - 1e-8
  );
}

function countdownPhaseValid(state: PongState): boolean {
  return (
    scoresUnderTarget(state) && state.winner === null && state.countdown > 0
  );
}

function completedPhaseValid(state: PongState): boolean {
  if (state.variant?.scoring === 'survival')
    return (
      state.winner === null &&
      state.feedback.points === state.targetScore &&
      state.countdown === 0
    );
  return competitiveFinish(state);
}
function competitiveFinish(state: PongState) {
  const winner = state.winner;
  if (!winner || state.countdown !== 0) return false;
  const points = state.score[winner];
  const other = state.score[otherPongSide(winner)];
  if (state.variant?.scoring === 'deuce') {
    return (
      points <= suddenDeathTarget(state) &&
      points > other &&
      winsPointTarget(state, winner, points) &&
      !winsPointTarget(state, winner, points - 1)
    );
  }
  return (
    points >= state.targetScore &&
    points - pointValue(state) < state.targetScore &&
    other < state.targetScore
  );
}

function validPhase(state: PongState, config: PongConfig): boolean {
  if (!feedbackMatchesScore(state)) return false;
  if (state.phase === 'playing') return playingPhaseValid(state, config);
  if (!ballCentered(state, config)) return false;
  if (state.phase === 'countdown') return countdownPhaseValid(state);
  return completedPhaseValid(state);
}

function isPongState(value: unknown, config: PongConfig): value is PongState {
  if (!isPongStateShape(value, config)) return false;
  const effective = effectivePongConfig(config, value.variant);
  const speed = Math.hypot(value.ball.vx, value.ball.vy);
  const extra = value.variant?.arcade?.extra;
  if (extra && Math.hypot(extra.vx, extra.vy) > effective.maxBallSpeed + 1e-8)
    return false;
  return validPhase(value, effective) && speed <= effective.maxBallSpeed + 1e-8;
}

function paddleFields(paddle: PongPaddle): PongPaddle {
  return { y: paddle.y, input: paddle.input, inputTick: paddle.inputTick };
}

function canonicalArcade(a: Arcade): Arcade {
  return {
    frequency: a.frequency,
    clock: a.clock,
    index: a.index,
    owner: a.owner,
    pickup: a.pickup
      ? {
          kind: a.pickup.kind,
          x: a.pickup.x,
          y: a.pickup.y,
          ready: a.pickup.ready,
        }
      : null,
    active: a.active,
    remaining: a.remaining,
    beneficiary: a.beneficiary,
    held: a.held,
    extra: a.extra
      ? {
          x: a.extra.x,
          y: a.extra.y,
          vx: a.extra.vx,
          vy: a.extra.vy,
          cooldown: a.extra.cooldown,
        }
      : null,
  };
}

function canonicalStats(
  s: NonNullable<PongState['stats']>
): NonNullable<PongState['stats']> {
  return {
    peak: s.peak,
    rally: s.rally,
    best: s.best,
    collected: s.collected,
    serveWins: s.serveWins,
    freeze: s.freeze,
    impact: s.impact,
    x: s.x,
    y: s.y,
  };
}

function arcadeSettings(variant: PongVariant) {
  return {
    ...(variant.arcade && { arcade: canonicalArcade(variant.arcade) }),
    ...(variant.training && { training: variant.training }),
    ...(variant.acceleration && { acceleration: variant.acceleration }),
  };
}
function canonicalVariant(variant: PongVariant): PongVariant {
  return {
    ...arcadeSettings(variant),
    spin: variant.spin,
    scoring: variant.scoring,
    curve: variant.curve,
    rally: variant.rally,
    best: variant.best,
    ...(variant.arena !== undefined && { arena: variant.arena }),
    ...(variant.pace !== undefined && { pace: variant.pace }),
    ...(variant.paddle !== undefined && { paddle: variant.paddle }),
    ...(variant.superSpin === true && { superSpin: true }),
    ...(variant.arenaTick !== undefined && { arenaTick: variant.arenaTick }),
    ...(variant.warpCooldown !== undefined && {
      warpCooldown: variant.warpCooldown,
    }),
    ...(variant.obstacles !== undefined && { obstacles: variant.obstacles }),
  };
}

function canonical(state: PongState): PongState {
  const { ball, score, feedback } = state;
  return {
    targetScore: state.targetScore,
    ...(state.variant && { variant: canonicalVariant(state.variant) }),
    phase: state.phase,
    countdown: state.countdown,
    servingToward: state.servingToward,
    paddles: {
      left: paddleFields(state.paddles.left),
      right: paddleFields(state.paddles.right),
    },
    ball: { x: ball.x, y: ball.y, vx: ball.vx, vy: ball.vy },
    score: { left: score.left, right: score.right },
    winner: state.winner,
    feedback: {
      walls: feedback.walls,
      paddles: feedback.paddles,
      points: feedback.points,
      serves: feedback.serves,
    },
    ...(state.stats && { stats: canonicalStats(state.stats) }),
  };
}

function parseJson(encoded: string): unknown {
  try {
    return JSON.parse(encoded);
  } catch {
    return undefined;
  }
}

export function pongCodec(config: PongConfig): SimulationCodec<PongState> {
  return {
    encode: (state) => {
      if (!isPongState(state, config)) throw new Error('invalid Pong state');
      return JSON.stringify(canonical(state));
    },
    decode: (encoded) => {
      const value = parseJson(encoded);
      return isPongState(value, config) ? canonical(value) : null;
    },
  };
}
