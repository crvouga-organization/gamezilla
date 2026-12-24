import { dailyBugReportLimitApplicationLayer } from '@product/permissions-harness/application';
import { bindDecisions } from '@platform/dmn-shared/registry';

bindDecisions({
  spec: 'daily-bug-report-limit',
  layers: {
    'application decision': dailyBugReportLimitApplicationLayer(),
  },
});
