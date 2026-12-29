import type { Topic } from '@platform/pubsub-shared/topic';
import {
  type SqlClient,
  type SqlTransactionMode,
  schedulePipelinedCommit,
} from '@platform/sql-client-shared/interface';
import type { TopicChanges } from '@platform/sync-engine-shared/owner-changes';
import { allocateTopicPushSeqs } from './allocate-topic-push-seq';

export type RaisedNumbers = ReadonlyMap<Topic, string>;

export async function numberedTransaction<T>(
  db: SqlClient,
  body: (tx: SqlClient) => Promise<T>,
  options: {
    readonly now: () => number;
    readonly changed: (result: T) => TopicChanges;
    readonly mode?: SqlTransactionMode;
  }
): Promise<{ readonly result: T; readonly numbers: RaisedNumbers }> {
  return db.transaction(async (tx) => {
    const result = await body(tx);
    const numbers = await allocateTopicPushSeqs(
      tx,
      options.changed(result),
      options.now,
      () => schedulePipelinedCommit(tx)
    );
    return { result, numbers };
  }, options.mode);
}
