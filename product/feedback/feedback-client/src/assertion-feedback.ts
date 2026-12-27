import { requestBugReport } from './request-bug-report';

export const assertionFeedback = {
  capture(error: Error): void {
    document.dispatchEvent(new CustomEvent('product-crash', { detail: error }));
  },
  open: () => requestBugReport(),
};
