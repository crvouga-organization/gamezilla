import { asKeyword } from '@platform/keyword-shared/keyword';
import {
  createMessageNamespace,
  type Message,
} from '@platform/message-shared/message';
import type { RoomState } from '@platform/room-shared/types';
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
    spaceId: z.string().min(1).optional(),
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

export const MATCH_SEAT_CONTROLS_KEY = asKeyword('chess-match/seat-controls');

const FORBIDDEN_OWNER_KEYS: ReadonlySet<string> = new Set([
  '__proto__',
  'constructor',
  'prototype',
]);

const seatControlEntrySchema = z
  .object({
    clientId: z.string().min(1),
    tokenHash: z.string().regex(/^[0-9a-f]{64}$/),
    epoch: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  })
  .strict();

export type SeatControlEntry = z.infer<typeof seatControlEntrySchema>;

const matchSeatControlsSchema = z.record(
  z.string().min(1),
  seatControlEntrySchema
);

export const seatControlChangedSchema = seatControlEntrySchema
  .extend({
    ownerId: z
      .string()
      .min(1)
      .refine((id) => !FORBIDDEN_OWNER_KEYS.has(id)),
  })
  .strict();

export type SeatControlChangedPayload = z.infer<
  typeof seatControlChangedSchema
>;

export const SeatControlChanged = createMessageNamespace('chess-match')(
  'seat-control-changed',
  (value): value is SeatControlChangedPayload =>
    seatControlChangedSchema.safeParse(value).success
);

export function readMatchSeatControls(
  state: RoomState
): Readonly<Record<string, SeatControlEntry>> {
  const parsed = matchSeatControlsSchema.safeParse(
    state[MATCH_SEAT_CONTROLS_KEY]
  );
  return parsed.success ? parsed.data : {};
}

export function decideSeatControlChanged(
  state: RoomState,
  payload: SeatControlChangedPayload
) {
  const controls = readMatchSeatControls(state);
  const current = Object.hasOwn(controls, payload.ownerId)
    ? controls[payload.ownerId]
    : undefined;
  if (current !== undefined && payload.epoch <= current.epoch)
    return { ok: true as const, events: [] };
  return { ok: true as const, events: [SeatControlChanged(payload)] };
}

export function decideSeatControlsChanged(
  state: RoomState,
  payload: readonly SeatControlChangedPayload[]
): readonly Message[] {
  const controls = readMatchSeatControls(state);
  const events: Message[] = [];
  for (const entry of payload) {
    const current = Object.hasOwn(controls, entry.ownerId)
      ? controls[entry.ownerId]
      : undefined;
    if (current === undefined || entry.epoch > current.epoch)
      events.push(SeatControlChanged(entry));
  }
  return events;
}

export function applySeatControlChanged(
  state: RoomState,
  payload: SeatControlChangedPayload
): RoomState {
  const controls = readMatchSeatControls(state);
  const { ownerId, clientId, tokenHash, epoch } = payload;
  const current = Object.hasOwn(controls, ownerId)
    ? controls[ownerId]
    : undefined;
  if (current !== undefined && epoch <= current.epoch) return state;
  return {
    ...state,
    [MATCH_SEAT_CONTROLS_KEY]: {
      ...controls,
      [ownerId]: { clientId, tokenHash, epoch },
    },
  };
}
