import { bindObjectives } from '@platform/openslo-shared/registry';
import { liveMetricBinding } from './live-metrics';

bindObjectives(
  liveMetricBinding({
    spec: 'data-copies',
    slis: [
      'data-copy-checks-passing',
      'copies-brought-back',
      'database-hygiene-passing',
    ],
  })
);
