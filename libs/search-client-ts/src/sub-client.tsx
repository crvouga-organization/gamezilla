import { deferredComponent } from '@pkgs/async-root-client-ts/deferred-component';
import { createSearchClient } from './create-sub-client';

export const SEARCH_CLIENT = createSearchClient(
  deferredComponent(() => import('./search'))
);
