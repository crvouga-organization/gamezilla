import { bindObjectives } from '@platform/openslo-shared/registry';
import { liveMetricBinding } from './live-metrics';

bindObjectives({
  ...liveMetricBinding({
    spec: 'using-the-tabs',
    slis: ['first-opening-checks-passing', 'reopening-checks-passing'],
  }),
});
