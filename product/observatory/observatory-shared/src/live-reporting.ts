import { userTopic } from '@product/app-module-shared/sync';
import * as z from 'zod';
import { liveSessionIdSchema } from './live-session';

export const LIVE_HEARTBEAT_MS = 10 * 60_000;
export const LIVE_HEARTBEAT_RETRY_MS = 60_000;
export const LIVE_CHANGE_GATHER_MS = 3_000;
export const LIVE_HIDDEN_GRACE_MS = 30_000;
export const LIVE_WATCH_LEASE_MS = 5 * 60_000;
export const LIVE_WATCH_RENEW_MS = 2 * 60_000;
export const LIVE_ONLINE_WINDOW_MS = 2 * LIVE_HEARTBEAT_MS + 60_000;

const placeWantedSchema = z.object({
  type: z.literal('observatory.place-wanted'),
  accountId: z.string().min(1),
});
export type PlaceWanted = z.infer<typeof placeWantedSchema>;

export function placeWanted(accountId: string): {
  readonly topic: string;
  readonly data: PlaceWanted;
} {
  return {
    topic: userTopic(accountId),
    data: { type: 'observatory.place-wanted', accountId },
  };
}

export function isPlaceWanted(value: unknown, accountId: string): boolean {
  const parsed = placeWantedSchema.safeParse(value);
  return parsed.success && parsed.data.accountId === accountId;
}

export const liveWatchRequestSchema = z.object({
  sessionId: liveSessionIdSchema,
});
