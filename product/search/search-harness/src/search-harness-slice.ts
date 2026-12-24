import type { HarnessSlice } from '@product/test-world-harness/slices';

import { SEARCH_CLIENT } from '@product/search-client/sub-client';
import { SEARCH_HARNESS_ACTIONS } from './search-actions';
import { searchDoesNotHang } from './search-properties';

export const SEARCH_HARNESS_SLICE: HarnessSlice = {
  name: 'search',
  client: SEARCH_CLIENT,
  actions: SEARCH_HARNESS_ACTIONS,
  properties: [searchDoesNotHang],
};
