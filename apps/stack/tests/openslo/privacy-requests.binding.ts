import { bindObjectives } from '@platform/openslo-shared/registry';
import { liveMetricBinding } from './live-metrics';

bindObjectives(
  liveMetricBinding({
    spec: 'privacy-requests',
    slis: ['privacy-requests-done-on-time', 'profile-live-checks-passing'],
  })
);
