import { bindObjectives } from '@platform/openslo-shared/registry';
import { liveMetricBinding } from './live-metrics';

bindObjectives(
  liveMetricBinding({
    spec: 'synthetic-population',
    slis: ['synthetic-population-checks-passing'],
  })
);
