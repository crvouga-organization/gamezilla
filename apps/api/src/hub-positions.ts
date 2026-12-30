import type { Clock } from '@platform/clock-shared/types';
import type { Topic } from '@platform/pubsub-shared/topic';
import type { PositionsByTopic } from '@platform/pubsub-websocket-shared/wire';
import { readTopicPositions } from '@platform/sync-engine-server/topic-positions';
import { openRequestDb } from '@product/app-root-server/open-request-db-postgres';
import type { ApiWorkerEnv } from '@product/app-root-shared/env';
import {
  postgresConnectionString,
  readOptionalDatabaseUrlOverride,
} from '@product/app-root-shared/env';
import { appPostgresDbScope } from '@product/infra-storage-shared/scope';

export async function readHubPositions(
  env: ApiWorkerEnv,
  topics: readonly Topic[],
  now: Clock['now']
): Promise<PositionsByTopic> {
  const { sqlClient } = await openRequestDb(
    postgresConnectionString(env, readOptionalDatabaseUrlOverride(env) ?? ''),
    appPostgresDbScope(),
    { now, connections: 1 }
  );
  try {
    return await readTopicPositions(sqlClient, topics);
  } finally {
    void sqlClient.disconnect().catch(() => undefined);
  }
}
