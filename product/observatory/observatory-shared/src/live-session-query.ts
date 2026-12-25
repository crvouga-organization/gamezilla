import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { MAX_RESULT_BYTES } from '@platform/sync-engine-shared/v2';
import * as z from 'zod';
import { liveSessionIdSchema, OBSERVATORY_TOPIC } from './live-session';
import { onlineNowEntrySchema } from './online-now-query';

export const liveSessionResultSchema = z.discriminatedUnion('online', [
  z.object({ online: z.literal(false) }),
  z.object({
    online: z.literal(true),
    entry: onlineNowEntrySchema,
  }),
]);
export type LiveSessionResult = z.infer<typeof liveSessionResultSchema>;

export const liveSession = defineQuery({
  name: 'observatory.liveSession',
  params: z.object({ sessionId: liveSessionIdSchema }),
  sampleParams: { sessionId: '00000000-0000-4000-8000-000000000000' },
  result: liveSessionResultSchema,
  staleAfterMs: 5_000,
  maxBytes: MAX_RESULT_BYTES,
  entryChannel: () => [OBSERVATORY_TOPIC],
});
