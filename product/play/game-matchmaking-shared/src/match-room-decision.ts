import { createMessageNamespace } from '@platform/message-shared/message';
import * as z from 'zod';
import { MATCH_ROOM_MODULE } from './match-room';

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

export const SubmitMatchDecision = createMessageNamespace(MATCH_ROOM_MODULE)(
  'submit-decision',
  (value): value is SubmitMatchDecisionPayload =>
    submitMatchDecisionSchema.safeParse(value).success
);
