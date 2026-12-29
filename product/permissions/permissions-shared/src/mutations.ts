import { consumeQuotaMutation } from './consume-quota-mutation';

import { publishMembershipRules } from './manage-membership-rules';

export const PERMISSIONS_MUTATIONS = [
  consumeQuotaMutation,
  publishMembershipRules,
] as const;
