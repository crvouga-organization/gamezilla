import { exploratorySuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { FEEDBACK_TARGET } from '@product/feedback-harness/feedback-target';

exploratorySuite([FEEDBACK_TARGET], {
  seed: 'pull-request',
  batches: 14,
  scenariosPerBatch: 25,
});
