import { assert } from '@platform/assert-shared/singleton';
import { wallTimers } from '@platform/clock-shared/wall-timers';
import { polyfillDisposal } from '@platform/polyfill-shared/disposal';
import { createFailureHandler } from '@platform/ui-recovery-client/recovery';
import { assertionFeedback } from '@product/feedback-client/assertion-feedback';

polyfillDisposal();
assert.registerCrashHandler(
  createFailureHandler(wallTimers, assertionFeedback)
);
