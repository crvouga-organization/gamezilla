import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { MAX_RESULT_BYTES } from '@platform/sync-engine-shared/v2';
import * as z from 'zod';
import {
  liveActivitySchema,
  livePlaceSchema,
  OBSERVATORY_TOPIC,
} from './live-session';

export const ONLINE_NOW_LIMIT = 500;
const ONLINE_NOW_REFRESH_MS = 5_000;

export const onlineNowEntrySchema = z.object({
  sessionId: z.string(),
  username: z.string(),
  avatarConfig: z.string().nullable(),
  accountId: z.string(),
  place: livePlaceSchema,
  activity: liveActivitySchema,
  game: z.string().nullable(),
  heartbeatAtMs: z.number(),
});
export type OnlineNowEntry = z.infer<typeof onlineNowEntrySchema>;

export const onlineNowResultSchema = z.object({
  entries: z.array(onlineNowEntrySchema).max(ONLINE_NOW_LIMIT),
});

export const onlineNow = defineQuery({
  name: 'observatory.onlineNow',
  params: z.object({}),
  sampleParams: {},
  result: onlineNowResultSchema,
  staleAfterMs: ONLINE_NOW_REFRESH_MS,
  maxBytes: MAX_RESULT_BYTES,
  entryChannel: () => [OBSERVATORY_TOPIC],
});
