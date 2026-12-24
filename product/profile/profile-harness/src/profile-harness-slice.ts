import type { HarnessSlice } from '@product/test-world-harness/slices';

import { PROFILE_CLIENT } from '@product/profile-client/sub-client';
import { PROFILE_SUB } from '@product/profile-shared/sub';
import { PROFILE_HARNESS_ACTIONS } from './profile-actions';

export const PROFILE_HARNESS_SLICE: HarnessSlice = {
  name: 'profile',
  sub: PROFILE_SUB,
  client: PROFILE_CLIENT,
  actions: PROFILE_HARNESS_ACTIONS,
};
