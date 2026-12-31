import type { KnownDefect } from '@platform/exploratory-testing-shared/exploratory-suite';
import {
  FEEDBACK_TARGET,
  feedbackTarget,
} from '@product/feedback-harness/feedback-target';

export const missingSecondIssue = feedbackTarget((records) => {
  let submitted = 0;
  return {
    ...records,
    record: async (report) =>
      ++submitted === 2 ? { id: '2' } : records.record(report),
  };
});

export const FEEDBACK_DEFECTS: readonly KnownDefect[] = [
  {
    name: 'acknowledging the second bug report without opening an issue',
    breaks: 'feedback.accepted-reports-arrive',
    faulty: missingSecondIssue,
    correct: FEEDBACK_TARGET,
  },
  {
    name: 'forgetting received reports when a submission is retried',
    breaks: 'feedback.delivered-once',
    faulty: feedbackTarget((records) => ({
      ...records,
      find: async () => null,
    })),
    correct: FEEDBACK_TARGET,
  },
];
