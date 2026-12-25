import type { openFeedback } from '@pkgs/feedback-harness-ts/feedback-target';
import { stepsFor } from '@pkgs/gherkin-shared-ts/registry';

export const { Given, When, Then } =
  stepsFor<Awaited<ReturnType<typeof openFeedback>>>();
