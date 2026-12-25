import { bindObjectives } from '@platform/openslo-shared/registry';
import { liveMetricBinding } from './live-metrics';

bindObjectives(
  liveMetricBinding({
    spec: 'spaces-and-live-updates',
    slis: [
      'space-checks-passing',
      'live-update-checks-passing',
      'broker-pings-answered',
    ],
  })
);
