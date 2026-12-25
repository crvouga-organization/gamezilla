import { bindObjectives } from '@platform/openslo-shared/registry';
import { liveMetricBinding } from './live-metrics';

bindObjectives(
  liveMetricBinding({ spec: 'availability', slis: ['team-checks-passing'] })
);
