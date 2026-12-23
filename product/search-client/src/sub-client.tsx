import { deferredComponent } from '@platform/async-client/deferred-component';
import { createSearchClient } from './create-sub-client';

export const SEARCH_CLIENT = createSearchClient(
  deferredComponent(() => import('./search'))
);
