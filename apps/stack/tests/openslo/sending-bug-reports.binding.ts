import { bindObjectives } from '@platform/openslo-shared/registry';
import { liveMetricBinding } from './live-metrics';

bindObjectives(
  liveMetricBinding({
    spec: 'sending-bug-reports',
    slis: [
      'bug-reports-taken',
      'bug-reports-answered-within-two-and-a-half-seconds',
      'bug-reports-answered-within-five-seconds',
    ],
  })
);
