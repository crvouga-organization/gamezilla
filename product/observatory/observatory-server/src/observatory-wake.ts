import type { PubSub } from '@platform/pubsub-shared/interface';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { notifyChannels } from '@platform/sync-engine-server/notify-channels';
import { OBSERVATORY_TOPIC } from '@product/observatory-shared/live-session';
import { observatoryLiveSessions } from '@product/observatory-shared/tables';

export type ObservatoryWake = {
  readonly pubsub: PubSub;
  readonly sql: SqlClient;
  readonly now: () => number;
};

export const PRESENCE_TABLES: readonly string[] = [
  observatoryLiveSessions.name,
];

function wakeObservers(
  wake: ObservatoryWake,
  tables: readonly string[]
): Promise<void> {
  return notifyChannels({
    ...wake,
    topics: [OBSERVATORY_TOPIC],
    tables,
    label: 'observatory-live',
  });
}

export function presenceWake(wake: ObservatoryWake): () => Promise<void> {
  return () => wakeObservers(wake, PRESENCE_TABLES);
}
