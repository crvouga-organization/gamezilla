import type { QueryRegistry } from '@platform/sync-engine-shared/queries-types';
import { operationOutcomeQuery } from './operation-query';

export function withFrameworkQueries(product: QueryRegistry): QueryRegistry {
  return {
    ...product,
    [operationOutcomeQuery.name]: operationOutcomeQuery,
  };
}
