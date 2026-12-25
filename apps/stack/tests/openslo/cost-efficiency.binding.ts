import { bindObjectives } from '@pkgs/openslo-shared-ts/registry';
import { liveMetricBinding } from './live-metrics';

bindObjectives(
  liveMetricBinding({
    spec: 'cost-efficiency',
    slis: ['cost-efficiency-slos-passing'],
  })
);
