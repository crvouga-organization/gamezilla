import { createSearchClient } from './create-sub-client';

export const SEARCH_CLIENT = createSearchClient(() => import('./search'));
