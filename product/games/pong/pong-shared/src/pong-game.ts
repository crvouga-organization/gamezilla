import type {
  GamePositionRules,
  GameSide,
} from '@platform/turn-game-shared/game-rules';
import { defineSimulation } from '@platform/turn-game-shared/game-simulation';
import type { SimulationCodec } from '@platform/turn-game-shared/simulation';
import { defineGame } from '@product/game-session-shared/game-definition';
import { pongAutomation } from './pong-automation';
import { pongBot } from './pong-bot';
import { pongCodec } from './pong-codec';
import { pongConfig } from './pong-config';
import { createPongInterpolation } from './pong-interpolation';
import { createPongPredictionError } from './pong-presentation';
import { createPongSettle } from './pong-settle';
import {
  initialPongState,
  PONG_NEUTRAL_INPUT,
  type PongState,
  parsePongInput,
} from './pong-state';
import { createPongStep } from './pong-step';

import { configurePong, freshVariant } from './pong-variant';

const config = pongConfig();
const serialized = pongCodec(config);

function createPongPositionCodec(codec: SimulationCodec<PongState>) {
  let latestPosition: string | undefined;
  let latestState: PongState | null = null;
  let previousPosition: string | undefined;
  let previousState: PongState | null = null;
  const remember = (position: string, state: PongState | null) => {
    previousPosition = latestPosition;
    previousState = latestState;
    latestPosition = position;
    latestState = state;
    return state;
  };
  return {
    encode: (state: PongState) => `pong:${codec.encode(state)}`,
    decode: (position: string) => {
      if (position === latestPosition) return latestState;
      if (position === previousPosition)
        return remember(position, previousState);
      const decoded = position.startsWith('pong:')
        ? codec.decode(position.slice(5))
        : null;
      if (decoded === null) return null;
      return remember(position, decoded);
    },
  };
}

export const pongPositionCodec = createPongPositionCodec(serialized);
const requirePosition = (position: string) => {
  const state = pongPositionCodec.decode(position);
  if (state === null) throw new Error('invalid Pong position');
  return state;
};
const initial = () =>
  pongPositionCodec.encode(initialPongState(config, () => 0));
const step = createPongStep(config);
const sideLabel = (side: GameSide) => (side === 'white' ? 'Left' : 'Right');
const sharedLives = (state: PongState | null) =>
  state?.variant?.scoring === 'survival';

const positions: GamePositionRules = {
  id: 'pong',
  initial,
  recognizes: (position) => pongPositionCodec.decode(position) !== null,
  cooperative: (position) => sharedLives(pongPositionCodec.decode(position)),
  configuration: {
    apply: (position, choice) => {
      const state = pongPositionCodec.decode(position);
      const next = state && configurePong(state, choice);
      return next ? pongPositionCodec.encode(next) : null;
    },
    restart: (position) => {
      const { targetScore, variant } = requirePosition(position);
      return pongPositionCodec.encode({
        ...initialPongState(pongConfig({ targetScore }), () => 0),
        ...(variant && {
          variant: freshVariant(variant),
        }),
      });
    },
  },
};

const simulation = defineSimulation(
  {
    initialize: (random) => initialPongState(config, random),
    step: (state, inputs, context) =>
      step(
        state,
        inputs.map((input) => ({
          ...input,
          playerId:
            input.playerId === 'white'
              ? 'left'
              : input.playerId === 'black'
                ? 'right'
                : input.playerId,
        })),
        context
      ),
    parseInput: parsePongInput,
    result: (state) =>
      state.phase === 'completed' && sharedLives(state)
        ? { winner: 'draw', reason: 'shared lives exhausted' }
        : state.winner === null
          ? null
          : {
              winner: state.winner === 'left' ? 'white' : 'black',
              reason: 'score target',
            },
    phase: (state) => (state.phase === 'playing' ? 'running' : state.phase),
    checkpointKey: (state) => String(state.feedback.points),
    resetInputs: (state) => ({
      ...state,
      paddles: {
        left: { ...state.paddles.left, input: PONG_NEUTRAL_INPUT },
        right: { ...state.paddles.right, input: PONG_NEUTRAL_INPUT },
      },
    }),
  },
  pongPositionCodec,
  {
    tickRate: config.tickRate,
    snapshotRate: config.snapshotRate,
    maxCatchUpTicks: config.maxCatchUpTicks,
    maxQueuedInputs: config.maxQueuedInputs,
    maxInputLeadTicks: config.maxInputLeadTicks,
  },
  {
    bots: {
      input: (state, side, difficulty, context) =>
        pongBot(
          config,
          side === 'white' ? 'left' : 'right',
          difficulty
        )(state, context),
    },
    presentation: {
      interpolate: createPongInterpolation(config),
      presentPrediction: (confirmed, predicted) =>
        predicted.score.left === confirmed.score.left &&
        predicted.score.right === confirmed.score.right
          ? predicted
          : { ...confirmed, paddles: predicted.paddles },
      settle: createPongSettle(config),
      predictionError: createPongPredictionError(config),
    },
  }
);

export const pongGameShared = defineGame({
  rules: positions,
  simulation,
  continuousAutomation: pongAutomation(simulation),
  capabilities: {
    'vs-human': { localPlayers: true },
    'vs-bot': {
      bots: { difficulties: ['easy', 'medium', 'hard'] },
    },
    matchmaking: {
      namespace: 'pong/',
      notice: {
        side: sideLabel,
        ending: (reason) =>
          reason === 'score target'
            ? 'The score target was reached.'
            : undefined,
      },
    },
    history: {
      record: (position, _history, metadata) =>
        JSON.stringify({
          game: 'pong',
          participants: metadata.participants,
          outcome: metadata.outcome,
          reason: metadata.reason,
          score: requirePosition(position).score,
          targetScore: requirePosition(position).targetScore,
          variant: requirePosition(position).variant,
          stats: requirePosition(position).stats,
        }),
    },
  },
});
