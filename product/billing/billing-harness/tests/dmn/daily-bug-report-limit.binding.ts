import { bindDecisions } from '@platform/dmn-shared/registry';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { dailyBugReportLayers } from '@product/permissions-harness/quota-layers';

bindDecisions({
  spec: 'daily-bug-report-limit',
  layers: dailyBugReportLayers(BILLING_TABLES),
});
