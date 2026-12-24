import {
  apiRequestAsyncLocalStorage,
  requireRequestStore,
} from '@product/app-root-shared/request-scope';
import { UnauthorizedError } from '@product/auth-shared/unauthorized-error';
import { serverPubSub } from '@product/app-pubsub-server/server-pubsub';
import { SYNTHETIC_POPULATION_TOPIC } from '@product/synthetic-population-shared/synthetic-population-topic';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { notifyChannels } from '@platform/sync-engine-server/notify-channels';

const SYNTHETIC_POPULATION_NOTIFIED_TABLES = [
  'population_commands',
  'population_config',
  'population_events',
  'population_users',
  'population_workers',
] as const;

export type PopulationNotifyTarget = {
  readonly sql: SqlClient;
  readonly now: () => number;
};

export async function readSecret(name: string): Promise<string> {
  const value = (
    await requireRequestStore().secretStore.getOptional(name)
  )?.readSecretValue();
  if (value === undefined || value.length < 32)
    throw new UnauthorizedError('Synthetic Population is not configured');
  return value;
}

export async function notifyPopulationChanged(
  target: PopulationNotifyTarget
): Promise<void> {
  await notifyChannels({
    pubsub:
      apiRequestAsyncLocalStorage.getStore()?.pubsub ?? serverPubSub() ?? null,
    sql: target.sql,
    topics: [SYNTHETIC_POPULATION_TOPIC],
    tables: SYNTHETIC_POPULATION_NOTIFIED_TABLES,
    label: 'synthetic-population',
    now: target.now,
  });
}

export async function notifySyntheticPopulation(): Promise<void> {
  const store = apiRequestAsyncLocalStorage.getStore();
  if (store === undefined) return;
  await notifyPopulationChanged({
    sql: store.sqlClient,
    now: () => store.clock.now(),
  });
}
