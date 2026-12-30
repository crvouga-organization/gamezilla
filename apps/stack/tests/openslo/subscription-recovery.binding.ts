import { bindObjectives } from '@platform/openslo-shared/registry';
import { liveMetricBinding } from './live-metrics';

bindObjectives(
  liveMetricBinding({
    spec: 'subscription-recovery',
    slis: [
      'subscription-changes-shown-within-fifteen-minutes',
      'minutes-without-subscription-changes-over-15m',
      'minutes-within-half-an-hour-of-a-full-recheck',
      'subscription-rechecks-finishing',
    ],
  })
);
