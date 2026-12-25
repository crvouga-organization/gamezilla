import type { GameSimulationControls } from '@platform/turn-game-shared/game-presentation';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import type { SimulationReplica } from '@product/game-simulation-shared/simulation-replica';

export function simulationControls(surface: {
  readonly sides: readonly GameSide[];
  readonly paused: boolean;
  readonly stale: boolean;
  readonly replica: () => SimulationReplica | null | undefined;
}): GameSimulationControls {
  const { sides, replica } = surface;
  return {
    sides,
    paused: surface.paused,
    stale: surface.stale,
    onInput: (side, input) => {
      if (sides.includes(side)) replica()?.control(side, input);
    },
    onRelease: () => replica()?.release(),
  };
}
