import { bindObjectives } from '@platform/openslo-shared/registry';
import { liveMetricBinding } from './live-metrics';

bindObjectives(
  liveMetricBinding({
    spec: 'cost-efficiency',
    slis: ['cost-efficiency-slos-passing'],
  })
);
