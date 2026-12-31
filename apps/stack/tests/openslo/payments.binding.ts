import { bindObjectives } from '@platform/openslo-shared/registry';
import { liveMetricBinding } from './live-metrics';

bindObjectives(
  liveMetricBinding({
    spec: 'payments',
    slis: [
      'payment-checks-passing',
      'payment-confirmations-handled',
      'access-within-thirty-seconds-of-paying',
    ],
  })
);
