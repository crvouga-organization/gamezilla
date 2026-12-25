import { dailyBugReportLimitApplicationLayer } from '@libs/permissions-harness-ts/application';
import { bindDecisions } from '@pkgs/dmn-shared-ts/registry';

bindDecisions({
  spec: 'daily-bug-report-limit',
  layers: {
    'application decision': dailyBugReportLimitApplicationLayer(),
  },
});
