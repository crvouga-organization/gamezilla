import { GAME_SIDES } from '@platform/turn-game-shared/game-rules';
import type { SimulationExecution } from '@platform/turn-game-shared/simulation-execution';
import * as z from 'zod';

const integer = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
export const simulationExecutionSchema: z.ZodType<SimulationExecution> = z
  .object({
    epoch: z.string().min(1).max(256),
    generation: integer.min(1),
    inputGeneration: integer,
    tick: integer,
    acknowledged: z.record(z.string().min(1).max(256), integer),
    phase: z.enum(['countdown', 'running', 'paused', 'completed', 'abandoned']),
    started: z.boolean(),
    missing: z.array(z.enum(GAME_SIDES)).max(GAME_SIDES.length),
    expiresAt: integer.nullable(),
  })
  .strict();
