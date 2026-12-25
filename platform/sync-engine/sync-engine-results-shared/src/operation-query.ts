import type { Topic } from '@platform/pubsub-shared/topic';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { SYNC_ENGINE_OPERATIONS } from '@platform/sync-engine-shared/tables';
import {
  operationParamsSchema,
  operationWireSchema,
} from './operation-outcome';

const OPERATION_OUTCOME_QUERY = 'syncEngineOperation';

export const operationOutcomeQuery = defineQuery({
  name: OPERATION_OUTCOME_QUERY,
  params: operationParamsSchema,
  result: operationWireSchema,
  sampleParams: { mutationId: 'operation-sample' },
  retention: 'opportunistic',
  staleAfterMs: 60_000,
  sources: [SYNC_ENGINE_OPERATIONS],
  entryChannel: (_params, ctx): Topic[] => [`user:${ctx.actorId}`],
});
