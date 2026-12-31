import { createMessageNamespace } from '@platform/message-shared/message';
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

export const CLIENT_MATCH_DECISION_KINDS = [
  'resign',
  'abort',
  'offer-draw',
  'accept-draw',
  'decline-draw',
] as const;

export type ClientMatchDecisionKind =
  (typeof CLIENT_MATCH_DECISION_KINDS)[number];

const spaceControlSchema = z
  .object({
    clientId: z.string().min(1),
    token: z.string().min(1),
  })
  .strict();

const submitMatchDecisionSchema = z
  .object({
    gameId: z.string().min(1),
    kind: z.enum(CLIENT_MATCH_DECISION_KINDS),
    spaceId: z.string().min(1),
    spaceControl: spaceControlSchema.optional(),
  })
  .strict();

export type SubmitMatchDecisionPayload = z.infer<
  typeof submitMatchDecisionSchema
>;

export const SubmitMatchDecision = createMessageNamespace('chess-match')(
  'submit-decision',
  (value): value is SubmitMatchDecisionPayload =>
    submitMatchDecisionSchema.safeParse(value).success
);
