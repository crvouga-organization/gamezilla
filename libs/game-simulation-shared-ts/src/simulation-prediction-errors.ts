import type { GameSide } from '@pkgs/turn-game-shared-ts/game-rules';
import type { RegisteredSimulation } from '@pkgs/turn-game-shared-ts/game-simulation';

export function simulationPredictionErrors(
  simulation: RegisteredSimulation,
  sides: Iterable<GameSide>,
  compared: {
    readonly predicted: unknown;
    readonly authoritative: unknown;
    readonly agreed: 0 | null;
  }
): readonly number[] {
  const measure = simulation.presentation?.predictionError;
  if (measure === undefined) return [];
  const errors: number[] = [];
  for (const side of sides) {
    const error =
      compared.agreed ??
      measure(compared.predicted, compared.authoritative, side);
    if (error !== null && Number.isFinite(error) && error >= 0 && error <= 1)
      errors.push(error);
  }
  return errors;
}
