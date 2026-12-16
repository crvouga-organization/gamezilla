import { bindObjectives } from '@pkgs/openslo-shared-ts/registry';
import { liveMetricBinding } from './live-metrics';

bindObjectives(
  liveMetricBinding({
    spec: 'synthetic-population',
    slis: ['synthetic-population-checks-passing'],
  })
);
