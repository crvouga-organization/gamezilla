import { stepsFor } from '@platform/gherkin-shared/registry';
import type { openFeedback } from '@product/feedback-harness/feedback-target';

export const { Given, When, Then } =
  stepsFor<Awaited<ReturnType<typeof openFeedback>>>();
