import { bindObjectives } from '@platform/openslo-shared/registry';
import { deliveryMeasures, NOW_MS } from './delivery-product';

bindObjectives({
  spec: 'note-delivery',
  measure: deliveryMeasures(),
  nowMs: () => NOW_MS,
});
