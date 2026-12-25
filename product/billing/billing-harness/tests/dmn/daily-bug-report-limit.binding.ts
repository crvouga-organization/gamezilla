import { bindDecisions } from '@platform/dmn-shared/registry';
import { dailyBugReportLimitApplicationLayer } from '@product/permissions-harness/application';

bindDecisions({
  spec: 'daily-bug-report-limit',
  layers: {
    'application decision': dailyBugReportLimitApplicationLayer(),
  },
});
