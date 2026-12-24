import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { MAX_RESULT_BYTES } from '@platform/sync-engine-shared/v2';
import * as z from 'zod';
import { reportReason } from './report-target';

export const reportRow = z.object({
  id: z.string(),
  review_key: z.string(),
  reason: reportReason,
  target_kind: z.enum(['profile', 'space', 'puzzle']),
  subject_id: z.string(),
  target_id: z.string(),
  evidence: z.string().nullable(),
  detail: z.string().nullable(),
});
export type ReportRow = z.infer<typeof reportRow>;
export const reportQueue = defineQuery({
  name: 'reportQueue',
  params: z.object({}),
  sampleParams: {},
  entryChannel: false,
  sources: ['friends_reports', 'client_config'],
  result: z.object({ reports: z.array(reportRow).max(8) }),
  staleAfterMs: 30000,
  maxBytes: MAX_RESULT_BYTES,
});
