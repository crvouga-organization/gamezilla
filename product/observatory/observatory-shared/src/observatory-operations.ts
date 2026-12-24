import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import * as z from 'zod';
import { liveSessionIdSchema } from './live-session';

const WATCH_REQUEST_EXPIRY_MS = 30_000;

export const watchLiveSession = defineMutation({
  name: 'observatory.watchLiveSession',
  execution: 'server',
  args: z.object({ sessionId: liveSessionIdSchema }),
  result: z.object({ online: z.boolean() }),
  requiresOnline: true,
  expiresAfterMs: WATCH_REQUEST_EXPIRY_MS,
});

export const OBSERVATORY_OPERATIONS = [watchLiveSession] as const;
