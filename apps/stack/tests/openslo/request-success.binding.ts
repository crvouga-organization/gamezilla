import { bindObjectives } from '@platform/openslo-shared/registry';
import { liveMetricBinding } from './live-metrics';

bindObjectives(
  liveMetricBinding({
    spec: 'request-success',
    slis: ['people-requests-served', 'changes-saved-first-time'],
  })
);
