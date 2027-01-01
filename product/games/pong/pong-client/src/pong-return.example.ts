import { present } from '@platform/assert-shared/present';
import type { ConfirmedSimulationFrame } from '@product/game-menu-client/game-client';
import {
  pongGameShared,
  pongPositionCodec,
} from '@product/pong-shared/pong-game';
import { configurePong } from '@product/pong-shared/pong-variant';
import { createPongReturnCapture } from './pong-return';

const simulation = present(
  pongGameShared.registration.simulation,
  'Pong simulation'
);
const cpu = present(simulation.bots, 'Pong CPU');
const deltaMs = 1000 / simulation.timing.tickRate;
const snapshotTicks =
  simulation.timing.tickRate / simulation.timing.snapshotRate;

function configuredStart(side: 'white' | 'black', choices: readonly string[]) {
  const initial = simulation.initialize(
    side === 'white' ? 'retry-1' : 'retry-0'
  );
  let state = present(
    pongPositionCodec.decode(simulation.codec.encode(initial)),
    'Pong start'
  );
  for (const choice of ['1', ...choices])
    state = present(configurePong(state, choice), 'Pong mode');
  return state;
}

export function cpuRound(
  options: {
    readonly side?: 'white' | 'black';
    readonly choices?: readonly string[];
    readonly random?: number;
    readonly everyTick?: boolean;
  } = {}
) {
  const side = options.side ?? 'white';
  const playerId = side === 'white' ? 'black' : 'white';
  let state: unknown = configuredStart(side, options.choices ?? []);
  const frames: ConfirmedSimulationFrame[] = [];
  for (let tick = 1; tick <= 3600; tick++) {
    const context = {
      tick,
      elapsedMs: tick * deltaMs,
      deltaMs,
      random: () => options.random ?? 0.3,
    };
    const value = cpu.input(state, playerId, 'hard', context);
    state = simulation.step(
      state,
      [{ playerId, tick, sequence: tick, value }],
      context
    );
    const completed = simulation.result(state) !== null;
    if (completed || options.everyTick || tick % snapshotTicks === 0)
      frames.push({
        tick,
        side,
        position: simulation.codec.encode(state),
        completed,
      });
    if (completed) return frames;
  }
  throw new Error('Pong challenge did not finish');
}

export function retryExample() {
  const capture = createPongReturnCapture();
  const frames = cpuRound();
  for (const frame of frames) {
    const result = capture(frame);
    if (result) return result;
  }
  throw new Error('The CPU did not send a playable return');
}
