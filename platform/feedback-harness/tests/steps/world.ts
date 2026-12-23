import type { openFeedback } from '@platform/feedback-harness/feedback-target';
import { stepsFor } from '@platform/gherkin-shared/registry';

export const { Given, When, Then } =
  stepsFor<Awaited<ReturnType<typeof openFeedback>>>();
