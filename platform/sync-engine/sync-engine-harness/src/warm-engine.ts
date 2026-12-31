import { prefetchDeferred } from '@platform/async-shared/deferred';
import { describeQueries } from '@platform/sync-engine-snapshots-client/query-statements';
import { notesAllWithColorQuery, tagsAllQuery } from './hardening-fixtures';
import { exampleQueryRegistry } from './registries';

export async function warmEngine(): Promise<void> {
  await prefetchDeferred();
  await describeQueries({
    ...exampleQueryRegistry,
    [notesAllWithColorQuery.name]: notesAllWithColorQuery,
    [tagsAllQuery.name]: tagsAllQuery,
  });
}
