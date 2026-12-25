import type { Logger } from '@platform/logger-shared/logger';
import { createMetric } from '@platform/observability-shared/metric-contract';
import type { QueryTruncation } from '@platform/sync-engine-server/run-query';

export function countTruncatedQuery(
  log: Pick<Logger, 'warn'>
): (clip: QueryTruncation) => void {
  return (clip) => {
    log.warn('query snapshot truncated at its limit', {
      queryName: clip.queryName,
      limit: clip.limit,
    });
    createMetric({
      name: 'sync.query.truncations',
      description: 'Query snapshots clipped to their row limit',
      type: 'counter',
      unit: '{snapshot}',
      dimensions: {},
      environmentScoped: true,
    })(1, {});
  };
}
