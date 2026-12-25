// @io-wall-ok clock timers

import type { GameSimulationControls } from '@platform/turn-game-shared/game-presentation';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import { pongBot } from '@product/pong-shared/pong-bot';
import { pongConfig } from '@product/pong-shared/pong-config';
import { pongPositionCodec } from '@product/pong-shared/pong-game';
import {
  initialPongState,
  type PongState,
  parsePongInput,
} from '@product/pong-shared/pong-state';
import { createPongStep } from '@product/pong-shared/pong-step';
import {
  configurePong,
  effectivePongConfig,
} from '@product/pong-shared/pong-variant';
import type { JSX } from '@solidjs/web';
import { createSignal, onCleanup, onSettled, untrack } from 'solid-js';
import { createPongLiveInputs } from './pong-live-inputs.example';

const MAX_OWED_MS = 250;
const MAX_TICKS_PER_FRAME = 64;

type Held = ReturnType<typeof createPongLiveInputs>;

type FrameLoop = {
  readonly active: () => boolean;
  readonly start: () => void;
  readonly cancel: () => void;
};

function createFrameLoop(onFrame: (now: number) => boolean): FrameLoop {
  const loop: { next: FrameRequestCallback } = { next: () => undefined };
  let frame: number | undefined;
  loop.next = (now) => {
    frame = undefined;
    if (onFrame(now)) frame = requestAnimationFrame(loop.next);
  };
  return {
    active: () => frame !== undefined,
    start: () => {
      frame = requestAnimationFrame(loop.next);
    },
    cancel: () => {
      if (frame !== undefined) cancelAnimationFrame(frame);
    },
  };
}

function openingRally(
  config: ReturnType<typeof pongConfig>,
  choices: readonly string[] = []
): PongState {
  let base = initialPongState(config, () => 0);
  for (const choice of choices) {
    const next = configurePong(base, choice);
    if (next !== null) base = next;
  }
  const effective = effectivePongConfig(config, base.variant);
  return {
    ...base,
    servingToward: 'right',
    phase: 'playing',
    countdown: 0,
    ball: {
      x: effective.width / 2,
      y: effective.height / 3,
      vx: effective.ballSpeed * 0.8,
      vy: effective.ballSpeed * 0.6,
    },
    feedback: { walls: 0, paddles: 0, points: 0, serves: 1 },
  };
}

function catchUp(
  from: PongState,
  owedMs: number,
  tickMs: number,
  advance: (state: PongState) => PongState
): { readonly state: PongState; readonly owedMs: number } {
  let state = from;
  let owed = owedMs;
  for (
    let ticks = 0;
    ticks < MAX_TICKS_PER_FRAME &&
    owed >= tickMs &&
    state.phase !== 'completed';
    ticks++
  ) {
    owed -= tickMs;
    state = advance(state);
  }
  return { state, owedMs: owed };
}

function liveControls(
  sides: readonly GameSide[],
  held: Held,
  start: () => void
): GameSimulationControls {
  return {
    sides,
    paused: false,
    stale: false,
    onInput: (side, value) => {
      const input = parsePongInput(value);
      if (!input) throw new Error('Invalid Pong input');
      held.set(side, input);
      start();
    },
    onRelease: held.release,
  };
}

type PongLiveRallyProps = {
  sides: readonly GameSide[];
  choices?: readonly string[] | undefined;
  botSides?: readonly ('left' | 'right')[] | undefined;
  autoStart?: boolean | undefined;
  children: (
    position: () => string,
    controls: GameSimulationControls,
    checkpoint: () => string
  ) => JSX.Element;
};

function createRallyRunner(
  choices: readonly string[] | undefined,
  botSides: readonly ('left' | 'right')[] | undefined
) {
  const config = pongConfig({ targetScore: 11 });
  const step = createPongStep(config);
  const tickMs = 1000 / config.tickRate;
  const held = createPongLiveInputs();
  const bots = (botSides ?? []).map((side) => ({
    side,
    decide: pongBot(config, side, 'hard'),
  }));
  let tick = 0;
  return {
    tickMs,
    held,
    opening: openingRally(config, choices),
    advance: (from: PongState): PongState => {
      tick += 1;
      const context = {
        tick,
        deltaMs: tickMs,
        elapsedMs: tick * tickMs,
        random: () => 0.3,
      };
      const inputs = [
        ...held.sample(tick),
        ...bots.map((bot) => ({
          playerId: bot.side,
          tick,
          sequence: tick,
          value: bot.decide(from, context),
        })),
      ];
      return step(from, inputs, context);
    },
  };
}

export function PongLiveRally(props: PongLiveRallyProps): JSX.Element {
  const runner = untrack(() =>
    createRallyRunner(props.choices, props.botSides)
  );
  let rally = runner.opening;
  const initial = pongPositionCodec.encode(rally);
  const [position, setPosition] = createSignal(initial);
  const [checkpoint, setCheckpoint] = createSignal(initial);
  let last = 0;
  let owed = 0;
  const publish = (next: PongState) => {
    if (next === rally) return;
    const encoded = pongPositionCodec.encode(next);
    if (
      next.phase !== rally.phase ||
      next.feedback.points !== rally.feedback.points
    )
      setCheckpoint(encoded);
    rally = next;
    setPosition(encoded);
  };
  const playFrame = (now: number): boolean => {
    owed += Math.min(now - last, MAX_OWED_MS);
    last = now;
    const caught = catchUp(rally, owed, runner.tickMs, runner.advance);
    owed = caught.owedMs;
    publish(caught.state);
    return caught.state.phase !== 'completed';
  };
  const loop = createFrameLoop(playFrame);
  const start = () => {
    if (loop.active()) return;
    last = performance.now();
    loop.start();
  };
  onSettled(() => {
    if (props.autoStart) start();
  });
  onCleanup(loop.cancel);
  return (
    <>
      {props.children(
        position,
        liveControls(props.sides, runner.held, start),
        checkpoint
      )}
    </>
  );
}
