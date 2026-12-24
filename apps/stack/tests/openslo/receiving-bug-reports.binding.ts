import { bindObjectives } from '@platform/openslo-shared/registry';
import { liveMetricBinding } from './live-metrics';

bindObjectives(
  liveMetricBinding({
    spec: 'receiving-bug-reports',
    slis: ['bug-report-checks-passing'],
  })
);
