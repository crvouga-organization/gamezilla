import { bindObjectives } from '@platform/openslo-shared/registry';
import { liveMetricBinding } from './live-metrics';

bindObjectives(
  liveMetricBinding({
    spec: 'healthy-devices',
    slis: [
      'visits-without-a-crash',
      'screens-download-without-error',
      'requests-that-reach-the-app',
      'screens-download-without-error',
      'device-storage-opens',
      'idle-memory-within-budget',
      'idle-spells-that-stay-quiet',
    ],
  })
);
