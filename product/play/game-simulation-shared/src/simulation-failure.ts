import { assert } from '@platform/assert-shared/singleton';
import { ReproducibleError } from '@platform/observability-shared/reproducible-error';
import type {
  BotDifficulty,
  GameSide,
} from '@platform/turn-game-shared/game-rules';
import type {
  SimulationInput,
  SimulationOptions,
  SimulationSnapshot,
} from '@platform/turn-game-shared/simulation';

export type SimulationReproduction<S, I> = {
  readonly options: SimulationOptions;
  readonly before: SimulationSnapshot<S>;
  readonly inputs: readonly SimulationInput<I>[];
  readonly session?: SimulationReproductionSession;
};

export type SimulationReproductionSession = {
  readonly position: string;
  readonly bots: readonly {
    readonly side: GameSide;
    readonly difficulty: BotDifficulty;
  }[];
};

export class SimulationFailure<S, I> extends ReproducibleError {
  readonly reproduction: SimulationReproduction<S, I>;

  constructor(reproduction: SimulationReproduction<S, I>, cause: unknown) {
    assert.nonNegativeInteger(
      reproduction.before.tick,
      'simulation failure reproduction tick must be a nonnegative integer'
    );
    const reason = cause instanceof Error ? cause.message : String(cause);
    super(
      `simulation step ${reproduction.before.tick + 1} failed: ${reason}`,
      { cause },
      {
        format: 'simulation-step.v1',
        value: reproduction,
      }
    );
    this.name = 'SimulationFailure';
    this.reproduction = structuredClone(reproduction);
    Object.defineProperty(this, 'reproduction', {
      enumerable: false,
      writable: false,
    });
  }

  withSession(session: SimulationReproductionSession): SimulationFailure<S, I> {
    return new SimulationFailure({ ...this.reproduction, session }, this.cause);
  }
}
