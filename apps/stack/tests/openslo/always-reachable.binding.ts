import { bindObjectives } from '@platform/openslo-shared/registry';
import { liveMetricBinding } from './live-metrics';

bindObjectives(
  liveMetricBinding({
    spec: 'always-reachable',
    slis: [
      'outside-pings-answered',
      'outside-pings-answered-within-half-a-second',
      'outside-pings-answered-within-a-second',
    ],
  })
);
