import type { GameSide } from '@platform/turn-game-shared/game-rules';
import type { SimulationExecution } from '@platform/turn-game-shared/simulation-execution';

export function simulationAwaitsAbsence(
  execution: SimulationExecution | undefined
): execution is SimulationExecution & { readonly expiresAt: number } {
  return (
    execution !== undefined &&
    execution.expiresAt !== null &&
    execution.missing.length > 0 &&
    execution.phase !== 'completed' &&
    execution.phase !== 'abandoned'
  );
}

export function simulationAbsenceWinner(
  seats: readonly GameSide[],
  missing: readonly GameSide[]
): GameSide | null {
  if (seats.length !== 2 || missing.length !== 1) return null;
  return seats.find((side) => side !== missing[0]) ?? null;
}
