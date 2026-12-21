import { bindObjectives } from '@pkgs/openslo-shared-ts/registry';
import { REQUEST_ALERTING, REQUESTS_NOW_MS } from '../openslo/requests-product';

bindObjectives({
  spec: 'requests-served',
  measure: {
    'requests-answered': () =>
      Promise.resolve({ kind: 'totals', good: 0, total: 0 }),
  },
  nowMs: () => REQUESTS_NOW_MS,
  alerting: REQUEST_ALERTING,
});
