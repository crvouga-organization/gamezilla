import { membershipRulePreview } from './manage-membership-rules';
import { permissionQuotaLedgerQuery } from './permission-quota-ledger-query';

import { permissionRulesQuery } from './permission-rules-query';

export const PERMISSIONS_QUERIES = [
  permissionQuotaLedgerQuery,
  permissionRulesQuery,
  membershipRulePreview,
] as const;
