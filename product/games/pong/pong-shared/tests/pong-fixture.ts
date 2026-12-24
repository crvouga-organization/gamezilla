import { FixedStepSimulation } from '@product/game-simulation-shared/simulation-engine';
import { type PongConfig, pongConfig } from '@product/pong-shared/pong-config';
import { initialPongState } from '@product/pong-shared/pong-state';
import { createPongStep } from '@product/pong-shared/pong-step';
import { createSeededRng } from '@platform/uuid-shared/seeded-rng';

export function pongSimulation(
  seed = 'pong',
  config: PongConfig = pongConfig()
) {
  const initial = initialPongState(
    config,
    createSeededRng(seed).fork('initial').random
  );
  return new FixedStepSimulation(initial, createPongStep(config), {
    tickRate: config.tickRate,
    seed,
    maxCatchUpTicks: config.maxCatchUpTicks,
    maxInputLeadTicks: config.maxInputLeadTicks,
    maxQueuedInputs: config.maxQueuedInputs,
  });
}
